import type { HardWrappedPathFragmentRow } from './hard-wrapped-terminal-path-fragments'
import { GIT_NUMSTAT_PREFIX } from './terminal-git-brace-rename-links'
import type {
  TerminalLinkBuffer,
  TerminalLinkBufferLine,
  TerminalLinkBufferRange
} from './terminal-link-buffer'

export type WrappedLogicalRow = HardWrappedPathFragmentRow & {
  y: number
  startIndex: number
}

export type WrappedLogicalLine = {
  text: string
  rows: WrappedLogicalRow[]
  fingerprint: string
  numstatEnd?: number
  // Where a path joined from hard-wrapped rows ends; the text after it only gives the path's line.
  joinedPathEnd?: number
  // xterm treats a multiline range as covering the blank tail of its first row.
  linkRangeRow?: number
}

const MAX_SOFT_WRAPPED_LINK_ROWS = 200
const MAX_SOFT_WRAPPED_LINK_CHARS = 20_000

function translateLineWithCells(
  line: TerminalLinkBufferLine
): { text: string; columns: number[] } | null {
  let text = ''
  const columns: number[] = []
  let endColumn = 0

  for (let x = 0; x < line.length; x++) {
    const cell = line.getCell?.(x)
    if (!cell?.getWidth || !cell.getChars) {
      return null
    }

    const width = cell.getWidth()
    if (width === 0) {
      continue
    }

    const chars = cell.getChars() || ' '
    text += chars
    for (let i = 0; i < chars.length; i++) {
      columns.push(x)
    }
    endColumn = x + Math.max(width, 1)
  }

  columns.push(endColumn)
  return { text, columns }
}

export function translateLineWithColumns(line: TerminalLinkBufferLine): {
  text: string
  columns: number[]
} {
  const columns: number[] = []
  const text = line.translateToString(false, 0, undefined, columns)

  if (columns.length === text.length + 1) {
    return { text, columns }
  }

  const cellTranslation = translateLineWithCells(line)
  if (cellTranslation) {
    return cellTranslation
  }

  return {
    text,
    columns: Array.from({ length: text.length + 1 }, (_value, index) => index)
  }
}

function getWrappedRowsFingerprint(rows: WrappedLogicalRow[]): string {
  return rows
    .map(
      (row) => `${row.y}:${row.isWrapped ? 1 : 0}:${row.lineLength}:${row.sourceText}\0${row.text}`
    )
    .join('\n')
}

export function toWrappedLogicalLine(rows: WrappedLogicalRow[], text: string): WrappedLogicalLine {
  return { text, rows: [...rows], fingerprint: getWrappedRowsFingerprint(rows) }
}

export function buildWrappedLogicalLine(
  buffer: TerminalLinkBuffer,
  bufferLineNumber: number
): WrappedLogicalLine | null {
  const y = bufferLineNumber - 1
  if (!buffer.getLine(y)) {
    return null
  }

  let startY = y
  let rowCount = 1
  while (startY > 0 && buffer.getLine(startY)?.isWrapped) {
    if (rowCount >= MAX_SOFT_WRAPPED_LINK_ROWS) {
      return null
    }
    startY--
    rowCount++
  }

  let endY = y
  while (buffer.getLine(endY + 1)?.isWrapped) {
    if (rowCount >= MAX_SOFT_WRAPPED_LINK_ROWS) {
      return null
    }
    endY++
    rowCount++
  }

  let text = ''
  const rows: WrappedLogicalRow[] = []
  for (let rowY = startY; rowY <= endY; rowY++) {
    const line = buffer.getLine(rowY)
    if (!line) {
      return null
    }
    const { text: sourceText, columns } = translateLineWithColumns(line)
    const nextLine = rowY < endY ? buffer.getLine(rowY + 1) : undefined
    // A wide glyph moved to the next row leaves an empty cell; an erased cell looks the same but is a real gap.
    const trim =
      sourceText.endsWith(' ') &&
      nextLine?.getCell?.(0)?.getWidth?.() === 2 &&
      line.getCell?.(line.length - 1)?.getChars?.() === ''
    const rowText = trim ? sourceText.slice(0, -1) : sourceText
    // Why: terminal hover runs on the renderer interaction path; enormous
    // no-newline blobs are not useful file links and can freeze the window.
    if (text.length + rowText.length > MAX_SOFT_WRAPPED_LINK_CHARS) {
      return null
    }
    rows.push({
      y: rowY,
      text: rowText,
      sourceText,
      columns: trim ? columns.slice(0, -1) : columns,
      startIndex: text.length,
      isWrapped: line.isWrapped,
      lineLength: line.length
    })
    text += rowText
  }

  const logicalLine = toWrappedLogicalLine(rows, text)
  if (text.endsWith(' ') && GIT_NUMSTAT_PREFIX.test(text)) {
    // xterm trims unused cells but keeps spaces written by Git. An erased continuation
    // can still be marked wrapped, so use the last row that actually has content.
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]
      const line = buffer.getLine(row.y)
      const printed = line?.getCell ? line.translateToString(true) : row.text.trimEnd()
      if (printed) {
        logicalLine.numstatEnd = row.startIndex + printed.length
        // Changing a blank cell to a printed space leaves the untrimmed text identical.
        logicalLine.fingerprint += `\0${logicalLine.numstatEnd}`
        break
      }
    }
  }
  return logicalLine
}

function mapLogicalIndexToBufferPosition(
  rows: WrappedLogicalRow[],
  index: number,
  bias: 'start' | 'end'
): { x: number; y: number } | null {
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex]
    const rowStart = row.startIndex
    const rowEnd = rowStart + row.text.length
    const isTarget =
      bias === 'start'
        ? index < rowEnd || (index === rowEnd && rowIndex === rows.length - 1)
        : index <= rowEnd && (index > rowStart || rowIndex === 0)

    if (!isTarget) {
      continue
    }

    const localIndex = Math.max(0, Math.min(index - rowStart, row.columns.length - 1))
    const column = row.columns[localIndex] ?? localIndex
    return { x: column, y: row.y + 1 }
  }

  return null
}

export function rangeForParsedFileLink(
  logicalLine: WrappedLogicalLine,
  startIndex: number,
  endIndex: number
): TerminalLinkBufferRange | null {
  let { rows } = logicalLine
  // A caller that already supplied one row has selected its own range.
  if (logicalLine.linkRangeRow !== undefined && rows.length > 1) {
    const row = rows.find(({ y }) => y + 1 === logicalLine.linkRangeRow)
    if (!row) {
      return null
    }
    startIndex = Math.max(startIndex, row.startIndex)
    endIndex = Math.min(endIndex, row.startIndex + row.text.length)
    if (startIndex >= endIndex) {
      return null
    }
    rows = [row]
  }
  const start = mapLogicalIndexToBufferPosition(rows, startIndex, 'start')
  const end = mapLogicalIndexToBufferPosition(rows, endIndex, 'end')
  if (!start || !end) {
    return null
  }

  return {
    // Why: xterm's link hit-test uses 1-based inclusive coordinates, while
    // parsed file links use zero-based half-open string indexes.
    start: { x: start.x + 1, y: start.y },
    end: { x: end.x, y: end.y }
  }
}
