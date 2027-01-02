import { hasByteOrderMark } from '../../../../../../shared/text/byte-order-mark'
import type { ParsedIpynb } from './ipynb-parse'

// Only walk text already validated by JSON.parse. Re-encoding an untouched number can round it.
const PRIMITIVE = /[^,\s}\]]+/y
// Skip runs of string keys and values. Dense escapes fall back to afterString.
const STRING_RUN = /(?:\s*"[^"\\]*(?:\\.[^"\\]*){0,8}"\s*[:,]?){1,128}/y
const STRUCTURE = /["{}[\]]/g
// Bound backtracking storage even for a stream with millions of escaped quotes.
const STRING_CHUNK = /[^"\\]*(?:\\.[^"\\]*){0,256}/y

export function skipSpace(text: string, start: number): number {
  while (text.charCodeAt(start) <= 32) {
    start++
  }
  return start
}

export function skipComma(text: string, end: number): number {
  const next = skipSpace(text, end)
  return text[next] === ',' ? skipSpace(text, next + 1) : next
}

function advance(pattern: RegExp, text: string, start: number): number {
  pattern.lastIndex = start
  if (!pattern.test(text)) {
    throw new Error('Invalid notebook JSON token')
  }
  return pattern.lastIndex
}

export function afterString(text: string, start: number): number {
  let quote = text.indexOf('"', start + 1)
  for (let i = 0; i < 4 && quote !== -1; i++) {
    if (text[quote - 1] !== '\\') {
      return quote + 1
    }
    if (text[quote - 2] === '\\') {
      break
    }
    quote = text.indexOf('"', quote + 1)
  }
  let position = start + 1
  while (position < text.length) {
    const end = advance(STRING_CHUNK, text, position)
    if (text[end] === '"') {
      return end + 1
    }
    if (end <= position) {
      break
    }
    position = end
  }
  throw new Error('Unterminated notebook string')
}

export function afterValue(text: string, start: number): number {
  if (text[start] === '"') {
    return afterString(text, start)
  }
  if (text[start] !== '[' && text[start] !== '{') {
    return advance(PRIMITIVE, text, start)
  }
  if (text[start + 1] === '}' || text[start + 1] === ']') {
    return start + 2
  }
  let depth = 1
  STRUCTURE.lastIndex = start + 1
  while (STRUCTURE.test(text)) {
    const token = text[STRUCTURE.lastIndex - 1]
    if (token === '"') {
      STRING_RUN.lastIndex = STRUCTURE.lastIndex - 1
      STRUCTURE.lastIndex = STRING_RUN.test(text)
        ? STRING_RUN.lastIndex
        : afterString(text, STRUCTURE.lastIndex - 1)
    } else if (token === '[' || token === '{') {
      depth++
    } else if (--depth === 0) {
      return STRUCTURE.lastIndex
    }
  }
  throw new Error('Unterminated notebook value')
}

function ipynbLineColumnOffset(
  text: string,
  line: number,
  column: number,
  lfPosition?: boolean
): number {
  if (line < 1) {
    return -1
  }
  // Search counts LF, while the editor also counts a lone CR. Both omit a leading BOM.
  const lineBreak = lfPosition ? /\r?\n/g : /\r\n?|\n/g
  let start = hasByteOrderMark(text) ? 1 : 0
  for (let current = 1; current < line; current++) {
    if (!lineBreak.test(text)) {
      return -1
    }
    start = lineBreak.lastIndex
  }
  const end = lineBreak.exec(text)?.index ?? text.length
  return Math.min(start + Math.max(1, column) - 1, end)
}

/** The visible cell whose JSON holds the first character at or after an offset; -1 when none does. */
export function findIpynbCellAtOffset(notebook: ParsedIpynb, offset: number): number {
  const text = notebook.sourceText
  if (offset < 0 || offset >= text.length) {
    return -1
  }
  const target = skipSpace(text, offset)
  if (target >= text.length) {
    return -1
  }
  let found = -1
  let pos = skipSpace(text, skipSpace(text, hasByteOrderMark(text) ? 1 : 0) + 1)
  while (pos < text.length && text[pos] !== '}') {
    const keyEnd = afterString(text, pos)
    const valueStart = skipSpace(text, skipSpace(text, keyEnd) + 1)
    let valueEnd: number
    if (text[valueStart] === '[') {
      const rawKey = text.slice(pos + 1, keyEnd - 1)
      const isCellsKey =
        rawKey === 'cells' ||
        (rawKey.includes('\\') && JSON.parse(text.slice(pos, keyEnd)) === 'cells')
      if (isCellsKey) {
        // JSON.parse uses the last occurrence of a duplicate key.
        found = -1
        let index = 0
        let start = skipSpace(text, valueStart + 1)
        while (start < text.length && text[start] !== ']') {
          const end = afterValue(text, start)
          if (start <= target && target < end) {
            found = index
          }
          start = skipComma(text, end)
          index++
        }
        valueEnd = start + 1
      } else {
        valueEnd = afterValue(text, valueStart)
      }
    } else {
      valueEnd = afterValue(text, valueStart)
    }
    pos = skipComma(text, valueEnd)
  }
  return notebook.visibleIndices.indexOf(found)
}

/** The visible cell whose JSON holds a 1-based line and column; -1 when none does. */
export function findIpynbCellAtLine(
  notebook: ParsedIpynb,
  line: number,
  column = 1,
  lfPosition?: boolean
): number {
  const offset = ipynbLineColumnOffset(notebook.sourceText, line, column, lfPosition)
  return offset < 0 ? -1 : findIpynbCellAtOffset(notebook, offset)
}
