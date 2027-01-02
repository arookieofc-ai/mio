import type { IBufferLine } from '@xterm/headless'
import type { HeadlessEmulator } from './headless-emulator'
import { isRecord } from '../../../shared/validation/is-record'
import type { TerminalBufferKind } from '../../../shared/terminal/predictive-echo/contracts'

export type ScreenLine = Pick<IBufferLine, 'length' | 'isWrapped'>

export type ScreenBuffer = {
  x: number
  y: number
  ybase: number
  lines: {
    length: number
    maxLength: number
    isFull: boolean
    get(index: number): ScreenLine | undefined
    onInsert(listener: (event: { amount: number }) => void): unknown
    onTrim(listener: (amount: number) => void): unknown
  }
}

type ApcStreamHandler = {
  start(): void
  put(data: Uint32Array, start: number, end: number): void
  end(success: boolean): boolean
}

/** xterm's public handler builds its string one character at a time, which stalls on a large image. */
export type ParserWithStreams = HeadlessEmulator['responderParser'] & {
  _core?: {
    rows: number
    buffers?: { normal: ScreenBuffer; alt: ScreenBuffer }
    _inputHandler?: {
      _parser?: { registerApcHandler(id: { final: string }, handler: ApcStreamHandler): void }
    }
  }
}

export type ScreenSource = {
  active(): TerminalBufferKind
  buffer(screen: TerminalBufferKind): ScreenBuffer | undefined
  rows(): number
}

/** A full buffer reuses the line it trims off the top as its new last line; an insert keeps the last line. */
export function onLineRecycled(
  lines: ScreenBuffer['lines'],
  recycled: (line: ScreenLine | undefined) => void
): void {
  let insertTrims = false
  lines.onInsert(({ amount }) => {
    insertTrims = lines.length + amount > lines.maxLength
  })
  lines.onTrim((amount) => {
    const reused = !insertTrims && amount === 1 && lines.isFull
    insertTrims = false
    if (reused) {
      recycled(lines.get(lines.length - 1))
    }
  })
}

/** One image without its terminal, for a rebuilt emulator or a restarted app. */
export type SavedKittyImage = {
  control: string
  payload: string
  placements: Record<TerminalBufferKind, string[]>
  /** With the screen row and column each one showed at. */
  cursorPlacements: Record<TerminalBufferKind, string[]>
}

function isScreenStrings(value: unknown): value is Record<TerminalBufferKind, string[]> {
  return (
    isRecord(value) &&
    [value.normal, value.alternate].every(
      (list) => Array.isArray(list) && list.every((item) => typeof item === 'string')
    )
  )
}

/** Older daemons send none, and a malformed entry must not cost the rest of the session. */
export function parseSavedKittyImages(value: unknown): SavedKittyImage[] {
  return Array.isArray(value)
    ? value
        .slice(-256)
        .filter(
          (image): image is SavedKittyImage =>
            isRecord(image) &&
            typeof image.control === 'string' &&
            typeof image.payload === 'string' &&
            image.payload.length <= 8 * 1024 * 1024 &&
            /^[A-Za-z0-9+/]*={0,2}$/.test(image.payload) &&
            isScreenStrings(image.placements) &&
            isScreenStrings(image.cursorPlacements)
        )
    : []
}
