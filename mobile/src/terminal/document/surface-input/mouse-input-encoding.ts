import { notify } from '../host-bridge/host-notify'
import type { TerminalDocumentScope } from '../document-scope'
import { ESC } from './escape-introducers'
import { viewportToMouseReportCell, type MouseReportCell } from './mouse-report-cell'

export function isAlternateBufferActive(scope: TerminalDocumentScope) {
  try {
    return !!(
      scope.term &&
      scope.term.buffer &&
      scope.term.buffer.active &&
      scope.term.buffer.active.type === 'alternate'
    )
  } catch {
    return false
  }
}

export function getMouseTrackingMode(scope: TerminalDocumentScope) {
  try {
    if (scope.term && scope.term.modes && typeof scope.term.modes.mouseTrackingMode === 'string') {
      const mode = scope.term.modes.mouseTrackingMode
      if (mode === 'x10' || mode === 'vt200' || mode === 'drag' || mode === 'any') {
        return mode
      }
      return 'none'
    }
  } catch {}
  if (
    scope.trackedMouseTrackingMode === 'x10' ||
    scope.trackedMouseTrackingMode === 'vt200' ||
    scope.trackedMouseTrackingMode === 'drag' ||
    scope.trackedMouseTrackingMode === 'any'
  ) {
    return scope.trackedMouseTrackingMode
  }
  return 'none'
}

export function repeatSequence(sequence: string, count: number) {
  let out = ''
  for (let i = 0; i < count; i++) {
    out += sequence
  }
  return out
}

export function buildArrowScrollSequence(scope: TerminalDocumentScope, lines: number) {
  let prefix = '['
  try {
    if (scope.term && scope.term.modes && scope.term.modes.applicationCursorKeysMode) {
      prefix = 'O'
    }
  } catch {}
  return ESC + prefix + (lines < 0 ? 'A' : 'B')
}

export function buildMouseWheelSequence(
  scope: TerminalDocumentScope,
  lines: number,
  clientX: number,
  clientY: number
) {
  if (!scope.mouseEncodingKnown) {
    return ''
  }
  const cell = viewportToMouseReportCell(scope, clientX, clientY)
  if (!cell) {
    return ''
  }
  const eventCode = lines < 0 ? 64 : 65
  return encodeMouseReport(scope, cell, eventCode, 'report')
}

export function encodeMouseReport(
  scope: TerminalDocumentScope,
  cell: MouseReportCell,
  eventCode: 0 | 32 | 64 | 65,
  phase: 'report' | 'release' | 'click'
): string {
  const pixels = scope.sgrMousePixelsMode
  if (pixels || scope.sgrMouseMode) {
    // Mode 1016 uses zero-based pixels; SGR cells are one-based.
    const sgrCol = pixels ? cell.x : cell.col + 1
    const sgrRow = pixels ? cell.y : cell.row + 1
    if (!isSafeSgrMouseCoordinate(sgrCol) || !isSafeSgrMouseCoordinate(sgrRow)) {
      return ''
    }
    const prefix = `${ESC}[<${eventCode};${sgrCol};${sgrRow}`
    return phase === 'click' ? `${prefix}M${prefix}m` : prefix + (phase === 'release' ? 'm' : 'M')
  }
  const col = cell.col + 1 + 32
  const row = cell.row + 1 + 32
  // Legacy high bytes are unsafe through JSON/RPC.
  if (col > 126 || row > 126) {
    return ''
  }
  const position = String.fromCharCode(col, row)
  const legacy = (button: number) => `${ESC}[M${String.fromCharCode(button)}${position}`
  return phase === 'click'
    ? legacy(eventCode + 32) + legacy(35)
    : legacy(phase === 'release' ? 35 : eventCode + 32)
}

export function isSafeSgrMouseCoordinate(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 9999
}

export function buildMouseClickInput(
  scope: TerminalDocumentScope,
  clientX: number,
  clientY: number
) {
  const mouseTrackingMode = getMouseTrackingMode(scope)
  if (!isClickMouseTrackingMode(mouseTrackingMode) || !scope.mouseEncodingKnown) {
    return ''
  }
  const cell = viewportToMouseReportCell(scope, clientX, clientY)
  if (!cell) {
    return ''
  }
  return encodeMouseReport(scope, cell, 0, mouseTrackingMode === 'x10' ? 'report' : 'click')
}

export function isClickMouseTrackingMode(mode: string) {
  return mode !== 'none'
}

export function isWheelMouseTrackingMode(mode: string) {
  return mode !== 'none' && mode !== 'x10'
}

// Replay may omit encoding; guessed legacy reports could type escape bytes into the TUI, so scroll locally.
export function isWheelEncodingUnproven(scope: TerminalDocumentScope, mode: string) {
  return isWheelMouseTrackingMode(mode) && !scope.mouseEncodingKnown
}

export function shouldRouteScrollToTerminalInput(scope: TerminalDocumentScope) {
  const mode = getMouseTrackingMode(scope)
  if (isWheelEncodingUnproven(scope, mode)) {
    return false
  }
  return isWheelMouseTrackingMode(mode) || isAlternateBufferActive(scope)
}

export function buildMouseWheelScrollInput(
  scope: TerminalDocumentScope,
  lines: number,
  clientX: number,
  clientY: number
) {
  const count = Math.min(Math.abs(lines), 32)
  if (count === 0) {
    return ''
  }
  const sequence = buildMouseWheelSequence(scope, lines, clientX, clientY)
  if (!sequence) {
    return ''
  }
  return repeatSequence(sequence, count)
}

export function buildTuiScrollInput(
  scope: TerminalDocumentScope,
  lines: number,
  clientX: number,
  clientY: number
) {
  const count = Math.min(Math.abs(lines), 32)
  if (count === 0) {
    return ''
  }
  const mouseTrackingMode = getMouseTrackingMode(scope)
  let sequence = ''
  if (isWheelMouseTrackingMode(mouseTrackingMode)) {
    sequence = buildMouseWheelSequence(scope, lines, clientX, clientY)
  }
  if (!sequence) {
    sequence = buildArrowScrollSequence(scope, lines)
  }
  return repeatSequence(sequence, count)
}

export function routeScrollLines(
  scope: TerminalDocumentScope,
  lines: number,
  clientX: number,
  clientY: number
) {
  if (!scope.term || lines === 0) {
    return
  }
  const mouseTrackingMode = getMouseTrackingMode(scope)
  const alternateBufferActive = isAlternateBufferActive(scope)
  if (isWheelEncodingUnproven(scope, mouseTrackingMode)) {
    scope.term.scrollLines(lines)
    return
  }
  if (isWheelMouseTrackingMode(mouseTrackingMode)) {
    // Mouse-aware TUIs receive wheel input before scrollback, including on the normal buffer.
    const mouseInput = buildMouseWheelScrollInput(scope, lines, clientX, clientY)
    if (mouseInput) {
      notify(scope, { type: 'terminal-input', bytes: mouseInput })
      return
    }
    // Wide-cell legacy encoding may be unsafe; send bounded arrows while the TUI owns scrolling.
    const fallbackInput = buildTuiScrollInput(scope, lines, clientX, clientY)
    if (fallbackInput) {
      notify(scope, { type: 'terminal-input', bytes: fallbackInput })
    }
    return
  }
  if (alternateBufferActive) {
    // Alternate-screen TUIs have no xterm scrollback; convert gestures into terminal input.
    const input = buildTuiScrollInput(scope, lines, clientX, clientY)
    if (input) {
      notify(scope, { type: 'terminal-input', bytes: input })
    }
    return
  }
  scope.term.scrollLines(lines)
}
