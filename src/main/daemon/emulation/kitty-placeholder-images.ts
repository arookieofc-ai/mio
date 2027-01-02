import type { HeadlessEmulator } from './headless-emulator'
import {
  asciiText,
  controlFor,
  fileKey,
  parseCommand,
  PLACEMENT_KEYS,
  type KittyCommand
} from './kitty-image-commands'
import type { ParserWithStreams, ScreenLine } from './kitty-image-screens'
import { KittyImageStore, MAX_TERMINAL_IMAGES, type RetainedImage } from './kitty-image-store'
import type {
  TerminalKittyFileRequest,
  TerminalKittyFileResult
} from '../../../shared/terminal/images/terminal-kitty-file'

const MAX_CONTROL_CHARS = 512
const SEMICOLON = 0x3b

type ScreenEmulator = Pick<HeadlessEmulator, 'responderParser' | 'isAlternateScreen'>

/**
 * The Kitty images a terminal shows, through placeholder cells (Claude Code) or drawn at the cursor
 * (Codex). Text snapshots carry neither the pixels nor the cursor placements, so a rebuilt view needs
 * these back. Images stay in memory and never enter durable history.
 */
export class KittyPlaceholderImages extends KittyImageStore {
  private control = ''
  /** The image whose payload is arriving; undefined while the control data still is. */
  private receiving: RetainedImage | null | undefined

  static of(emulator: ScreenEmulator): KittyPlaceholderImages {
    const parser: ParserWithStreams = emulator.responderParser
    const images = new KittyPlaceholderImages({
      active: () => (emulator.isAlternateScreen ? 'alternate' : 'normal'),
      buffer: (screen) => parser._core?.buffers?.[screen === 'normal' ? 'normal' : 'alt'],
      rows: () => parser._core?.rows ?? 0
    })
    images.follow(parser)
    return images
  }

  private follow(parser: ParserWithStreams): void {
    parser._core?._inputHandler?._parser?.registerApcHandler({ final: 'G' }, this)
    const reset = (): boolean => {
      this.dispose()
      return false
    }
    parser.registerEscHandler({ final: 'c' }, reset)
    parser.registerCsiHandler({ intermediates: '!', final: 'p' }, reset)
    parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => {
      if (params.some((mode) => mode === 47 || mode === 1047 || mode === 1049)) {
        this.images.forEach((image) => this.clearPlacements(image, 'alternate'))
      }
      return false
    })
    parser.registerCsiHandler({ final: 'J' }, ([mode]) => {
      this.eraseInDisplay(Number(mode ?? 0))
      return false
    })
  }

  start(): void {
    this.control = ''
    this.receiving = undefined
  }

  put(data: Uint32Array, start: number, end: number): void {
    let payloadStart = start
    if (this.receiving === undefined) {
      const separator = data.subarray(start, end).indexOf(SEMICOLON)
      const controlEnd = separator === -1 ? end : start + separator
      if (this.control.length + controlEnd - start > MAX_CONTROL_CHARS) {
        this.control = ''
        this.receiving = null
      } else {
        this.control += asciiText(data, start, controlEnd)
      }
      if (separator === -1 || this.receiving === null) {
        return
      }
      this.receiving = this.receiverFor(parseCommand(this.control))
      payloadStart = controlEnd + 1
    }
    const image = this.receiving
    if (image?.replayable && this.pending === image) {
      this.setPayload(image, image.payload + asciiText(data, payloadStart, end))
    }
  }

  end(success: boolean): boolean {
    if (this.control.length > 0 && success) {
      this.finish(parseCommand(this.control))
    } else if (this.receiving) {
      this.release(this.receiving)
    }
    return false
  }

  /** Keeps the bytes the pane was shown, because the file may change or go before a replay. */
  fileRead(request: TerminalKittyFileRequest, result: TerminalKittyFileResult): void {
    const key = fileKey(request.path, request.offset ?? 0, request.length)
    // Newest first: an older one with this path was printed while no pane was reading.
    const image = [...this.images.values()].toReversed().find((entry) => entry.unreadFile === key)
    if (image) {
      delete image.unreadFile
      this.setPayload(image, result.base64)
    }
  }

  protected override release(image: RetainedImage | null): void {
    super.release(image)
    // It outlives its command, so it would keep a released image's bytes reachable.
    if (image && this.receiving === image) {
      this.receiving = null
    }
  }

  private receiverFor(command: KittyCommand): RetainedImage | null {
    const action = command.get('a')
    const id = command.get('i')
    if (this.pending && !action && (!id || id === this.pending.command.get('i'))) {
      return this.pending
    }
    if (action && action !== 't' && action !== 'T') {
      return null
    }
    this.release(this.pending)
    const image = this.newImage(
      command,
      id !== undefined &&
        (action !== 'T' || command.get('U') === '1' || command.get('C') === '1') &&
        /^[df]$/.test(command.get('t') ?? 'd')
    )
    this.pending = image
    return image
  }

  private finish(command: KittyCommand): void {
    const image = this.receiving
    if (image) {
      if (this.pending === image && command.get('m') !== '1') {
        this.pending = null
        this.complete(image)
      }
    } else if (command.get('a') === 'd') {
      this.delete(command)
    } else if (command.get('a') === 'p') {
      const placed = this.images.get(command.get('i') ?? '')
      if (placed) {
        this.place(placed, command)
      }
    }
  }

  private complete(image: RetainedImage): void {
    const { command } = image
    const id = command.get('i') ?? ''
    const previous = this.images.get(id)
    if (previous) {
      // A new upload replaces only the placements of the screen it arrives on.
      const otherScreen = this.screens.active() === 'normal' ? 'alternate' : 'normal'
      image.placements[otherScreen] = previous.placements[otherScreen]
      image.cursorPlacements[otherScreen] = previous.cursorPlacements[otherScreen]
      this.release(previous)
    }
    if (!image.replayable || !/^[A-Za-z0-9+/]*={0,2}$/.test(image.payload)) {
      this.release(image)
      return
    }
    if (command.get('t') === 'f') {
      const length = command.get('S')
      const path = Buffer.from(image.payload, 'base64').toString('utf8')
      image.unreadFile = fileKey(path, Number(command.get('O') ?? 0), length ? +length : undefined)
      this.setPayload(image, '')
    }
    this.images.set(id, image)
    const [oldest] = this.images.values()
    if (oldest && this.images.size > MAX_TERMINAL_IMAGES) {
      this.release(oldest)
    }
    if (command.get('a') === 'T') {
      this.place(image, command)
    }
  }

  private place(image: RetainedImage, command: KittyCommand): void {
    const screen = this.screens.active()
    const id = command.get('p') ?? '0'
    const control = controlFor(command, PLACEMENT_KEYS)
    if (command.get('U') === '1') {
      const placements = image.placements[screen]
      if (placements.size < MAX_TERMINAL_IMAGES) {
        placements.set(id, control)
      }
      return
    }
    const buffer = this.screens.buffer(screen)
    // Without C=1 the image moves the cursor, which this text-only model does not follow.
    if (buffer && command.get('C') === '1') {
      this.placeAt(image, screen, command, { row: buffer.y, column: buffer.x })
    }
  }

  private eraseInDisplay(mode: number): void {
    const screen = this.screens.active()
    const buffer = this.screens.buffer(screen)
    if (!buffer || mode > 2) {
      return
    }
    const start = mode === 0 ? buffer.y + (buffer.x === 0 ? 0 : 1) : 0
    const end = mode === 1 ? buffer.y : this.screens.rows()
    let rowByLine: Map<ScreenLine, number> | undefined
    this.dropCursorPlacements(screen, ({ line, rows }) => {
      rowByLine ??= this.screenRowsByLine(screen)
      const row = rowByLine.get(line)
      return row !== undefined && row < end && row + rows > start
    })
  }

  private delete(command: KittyCommand): void {
    this.release(this.pending)
    const selector = command.get('d') ?? 'a'
    const screen = this.screens.active()
    if (selector.toLowerCase() === 'a') {
      this.dropCursorPlacements(screen, () => true)
    }
    if (selector === 'A') {
      // Virtual placements are not on screen, so only images without one go.
      this.releaseUnplaced(this.images.values())
      return
    }
    const image = this.images.get(command.get('i') ?? '')
    if (!image || selector.toLowerCase() !== 'i') {
      return
    }
    const placement = command.get('p')
    if (placement === undefined) {
      this.clearPlacements(image, screen)
    } else {
      image.placements[screen].delete(placement)
      image.cursorPlacements[screen] = image.cursorPlacements[screen].filter(
        ({ id }) => id !== placement
      )
    }
    if (selector === 'I') {
      this.releaseUnplaced([image])
    }
  }
}
