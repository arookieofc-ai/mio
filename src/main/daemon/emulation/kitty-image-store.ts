import {
  controlFor,
  PLACEMENT_KEYS,
  type KittyCommand,
  MAX_REPLAY_PIXELS,
  placedPixels,
  transmitCommands,
  TRANSMISSION_KEYS,
  parseCommand
} from './kitty-image-commands'
import {
  onLineRecycled,
  type ScreenBuffer,
  type ScreenLine,
  type ScreenSource,
  type SavedKittyImage
} from './kitty-image-screens'
import type { TerminalBufferKind } from '../../../shared/terminal/predictive-echo/contracts'

/** The cursor placements that showed when the text at `seq` was captured. Weak, so it holds no bytes. */
type SnapshotMark = {
  seq: number
  placements: WeakMap<RetainedImage, Record<TerminalBufferKind, string[]>>
}

/** Other readers may capture between a pane's snapshot and its request for images. */
const MAX_SNAPSHOT_MARKS = 4

const MAX_TERMINAL_CHARS = 8 * 1024 * 1024
const MAX_TOTAL_CHARS = 32 * 1024 * 1024
/** The image addon's own cap, so nothing is kept that a rebuilt view would refuse. */
export const MAX_TERMINAL_IMAGES = 256

type ScreenPlacements = Record<TerminalBufferKind, Map<string, string>>

/** An image drawn at the cursor. It follows its line object, as the addon's rows do. */
type CursorPlacement = {
  control: string
  id: string
  line: ScreenLine
  column: number
  rows: number
}

export type RetainedImage = {
  command: KittyCommand
  payload: string
  /** The addon keeps placements per screen, so a rebuilt screen gets back only its own. */
  placements: ScreenPlacements
  cursorPlacements: Record<TerminalBufferKind, CursorPlacement[]>
  /** Set while the bytes are only a path; the pane's own read supplies them. */
  unreadFile?: string
  owner: KittyImageStore
  /** False for one a rebuilt view cannot place; tracked only because it replaces its id. */
  replayable: boolean
}

/** Every terminal's images, oldest first, so one process-wide limit covers them all. */
const oldestFirst = new Set<RetainedImage>()
let totalChars = 0

/** Images and where each screen shows them, within limits every terminal shares. */
export abstract class KittyImageStore {
  protected readonly images = new Map<string, RetainedImage>()
  protected pending: RetainedImage | null = null
  private chars = 0
  private readonly watchedLines = new WeakSet<ScreenBuffer['lines']>()

  private marks: SnapshotMark[] = []
  protected constructor(protected readonly screens: ScreenSource) {}

  /**
   * Commands that rebuild one screen's images, without replies: those its cells name with `ids` and
   * those drawn at the cursor. `ids` are the low 24 bits, all a cell's colour holds; a diacritic
   * carries the rest.
   */
  replayCommands(
    ids: ReadonlySet<number>,
    screen: TerminalBufferKind,
    paintedSeq?: number
  ): string[] {
    if (this.images.size === 0) {
      return []
    }
    const mark = this.marks.findLast(({ seq }) => seq === paintedSeq)
    const rowByLine = mark ? undefined : this.screenRowsByLine(screen)
    // Oldest first: the addon evicts in arrival order.
    return [...this.images.values()].flatMap((image) => {
      if (image.unreadFile !== undefined) {
        return []
      }
      const named = ids.has(Number(image.command.get('i')) & 0xffffff)
      const placements = [
        ...(named ? image.placements[screen].values() : []).map((control) => `U=1,q=2,${control}`),
        // Output after the mark still reaches the view, and moves or draws images there.
        ...(rowByLine
          ? this.shownCursorPlacements(image, screen, rowByLine)
          : (mark?.placements.get(image)?.[screen] ?? []))
      ].filter((control) => placedPixels(image, parseCommand(control)) <= MAX_REPLAY_PIXELS)
      if (placements.length === 0) {
        return []
      }
      return [
        ...transmitCommands(image),
        ...placements.map((placement) => `\x1b_Ga=p,${placement}\x1b\\`)
      ]
    })
  }

  /** Every finished image, oldest first, with its rows as of the text captured at `paintedSeq`. */
  save(paintedSeq?: number): SavedKittyImage[] {
    if (this.images.size === 0) {
      return []
    }
    const mark = this.marks.findLast(({ seq }) => seq === paintedSeq)
    const rows = {
      normal: this.screenRowsByLine('normal'),
      alternate: this.screenRowsByLine('alternate')
    }
    const cursorPlacements = (image: RetainedImage, screen: TerminalBufferKind): string[] =>
      mark
        ? (mark.placements.get(image)?.[screen] ?? [])
        : this.shownCursorPlacements(image, screen, rows[screen])
    return [...this.images.values()].flatMap((image) =>
      image.unreadFile === undefined
        ? {
            control: controlFor(image.command, TRANSMISSION_KEYS),
            payload: image.payload,
            placements: {
              normal: [...image.placements.normal.values()],
              alternate: [...image.placements.alternate.values()]
            },
            cursorPlacements: {
              normal: cursorPlacements(image, 'normal'),
              alternate: cursorPlacements(image, 'alternate')
            }
          }
        : []
    )
  }

  /** The screen must already hold the text the images were saved with. */
  restore(saved: readonly SavedKittyImage[]): void {
    for (const { control, payload, placements, cursorPlacements } of saved) {
      const command = parseCommand(control)
      const id = command.get('i')
      if (id === undefined) {
        continue
      }
      const image = this.newImage(command, true)
      this.release(this.images.get(id) ?? null)
      this.images.set(id, image)
      for (const screen of ['normal', 'alternate'] as const) {
        for (const placement of placements[screen].slice(-MAX_TERMINAL_IMAGES)) {
          const fields = parseCommand(placement)
          image.placements[screen].set(fields.get('p') ?? '0', controlFor(fields, PLACEMENT_KEYS))
        }
        for (const placement of cursorPlacements[screen]) {
          const shown = parseCommand(placement)
          this.placeAt(image, screen, shown, {
            row: Number(shown.get('R')) - 1,
            column: Number(shown.get('L')) - 1
          })
        }
      }
      this.setPayload(image, payload)
    }
  }

  /** Remembers where cursor images are now, for a view that paints the text captured at `seq`. */
  markSnapshot(seq: number): void {
    if (!this.images.size) {
      return
    }
    const placements: SnapshotMark['placements'] = new WeakMap()
    const images = [...this.images.values()].filter(
      ({ cursorPlacements }) =>
        cursorPlacements.normal.length + cursorPlacements.alternate.length > 0
    )
    if (images.length > 0) {
      const normal = this.screenRowsByLine('normal')
      const alternate = this.screenRowsByLine('alternate')
      for (const image of images) {
        placements.set(image, {
          normal: this.shownCursorPlacements(image, 'normal', normal),
          alternate: this.shownCursorPlacements(image, 'alternate', alternate)
        })
      }
    }
    this.marks = [...this.marks, { seq, placements }].slice(-MAX_SNAPSHOT_MARKS)
  }

  protected shownCursorPlacements(
    image: RetainedImage,
    screen: TerminalBufferKind,
    rowByLine: ReadonlyMap<ScreenLine, number>
  ): string[] {
    return image.cursorPlacements[screen].flatMap(({ control, line, column }) => {
      const row = rowByLine.get(line)
      return row === undefined ? [] : [`C=1,R=${row + 1},L=${column + 1},q=2,${control}`]
    })
  }

  dispose(): void {
    this.release(this.pending)
    for (const image of this.images.values()) {
      this.release(image)
    }
  }

  protected release(image: RetainedImage | null): void {
    if (!image || !oldestFirst.delete(image)) {
      return
    }
    totalChars -= image.payload.length
    this.chars -= image.payload.length
    if (this.pending === image) {
      this.pending = null
    }
    const id = image.command.get('i') ?? ''
    if (this.images.get(id) === image) {
      this.images.delete(id)
    }
  }

  protected newImage(command: KittyCommand, replayable: boolean): RetainedImage {
    const image: RetainedImage = {
      command,
      payload: '',
      placements: { normal: new Map(), alternate: new Map() },
      cursorPlacements: { normal: [], alternate: [] },
      owner: this,
      replayable
    }
    oldestFirst.add(image)
    return image
  }

  protected placeAt(
    image: RetainedImage,
    screen: TerminalBufferKind,
    command: KittyCommand,
    { row, column }: { row: number; column: number }
  ): void {
    const line = this.lineAt(screen, row)
    if (!line) {
      return
    }
    const id = command.get('p') ?? '0'
    const control = controlFor(command, PLACEMENT_KEYS)
    image.cursorPlacements[screen] = [
      ...image.cursorPlacements[screen].filter(
        (old) => (id === '0' || old.id !== id) && (old.line !== line || old.column !== column)
      ),
      { control, id, line, column, rows: Number(command.get('r') ?? 1) }
    ].slice(-MAX_TERMINAL_IMAGES)
  }

  /** A line to hold a cursor image, watched from now on. */
  private lineAt(screen: TerminalBufferKind, row: number | undefined): ScreenLine | undefined {
    const buffer = this.screens.buffer(screen)
    const line = row === undefined ? undefined : buffer?.lines.get(buffer.ybase + row)
    if (buffer && line) {
      this.watchRecycledLines(buffer.lines, screen)
    }
    return line
  }

  private watchRecycledLines(lines: ScreenBuffer['lines'], screen: TerminalBufferKind): void {
    if (!this.watchedLines.has(lines)) {
      this.watchedLines.add(lines)
      onLineRecycled(lines, (reused) =>
        this.dropCursorPlacements(screen, ({ line }) => line === reused)
      )
    }
  }

  protected screenRowsByLine(screen: TerminalBufferKind): Map<ScreenLine, number> {
    const rowByLine = new Map<ScreenLine, number>()
    const buffer = this.screens.buffer(screen)
    for (let row = 0; buffer && row < this.screens.rows(); row++) {
      const line = buffer.lines.get(buffer.ybase + row)
      if (line) {
        rowByLine.set(line, row)
      }
    }
    return rowByLine
  }

  protected dropCursorPlacements(
    screen: TerminalBufferKind,
    drops: (placement: CursorPlacement) => boolean
  ): void {
    for (const image of this.images.values()) {
      const placements = image.cursorPlacements[screen]
      if (placements.length > 0) {
        image.cursorPlacements[screen] = placements.filter((placement) => !drops(placement))
      }
    }
  }

  protected clearPlacements(image: RetainedImage, screen: TerminalBufferKind): void {
    image.placements[screen].clear()
    image.cursorPlacements[screen] = []
  }

  protected releaseUnplaced(images: Iterable<RetainedImage>): void {
    for (const image of images) {
      const { placements, cursorPlacements } = image
      if (
        placements.normal.size + placements.alternate.size === 0 &&
        cursorPlacements.normal.length + cursorPlacements.alternate.length === 0
      ) {
        this.release(image)
      }
    }
  }

  protected setPayload(image: RetainedImage, payload: string): void {
    const added = payload.length - image.payload.length
    image.payload = payload
    totalChars += added
    this.chars += added
    for (const oldest of this.images.values()) {
      if (this.chars <= MAX_TERMINAL_CHARS) {
        break
      }
      this.release(oldest)
    }
    // Still too large means this image alone passes the limit.
    if (this.chars > MAX_TERMINAL_CHARS) {
      this.release(image)
    }
    for (const oldest of oldestFirst) {
      if (totalChars <= MAX_TOTAL_CHARS) {
        break
      }
      oldest.owner.release(oldest)
    }
  }
}
