import { isPositiveSafeInteger } from '../validation/positive-safe-integer'

// A bare source location such as README.md:5 also matches the URL scheme grammar.
export const BARE_FILE_LOCATION_PATTERN =
  /^[^\s:/\\?#]+\.[\p{L}\p{N}_+-]+:\d+(?::\d+)?(?:-\d+(?::\d+)?)?$/u

/** One-based exclusive column. Without a column the entire last line is included. */
export type FileRangeEnd = { line: number; column?: number }

export type ParsedFileLinkLocation = {
  rangeEnd?: FileRangeEnd
  pathText: string
  line: number | null
  column: number | null
}

export type LineHashLocation = { line: number; column: number | null; rangeEnd?: FileRangeEnd }

export function fileRangeEnd(
  start: LineColumnLocation,
  line: unknown,
  column?: unknown
): FileRangeEnd | undefined {
  if (!isPositiveSafeInteger(line) || !start.line || line < start.line) {
    return
  }
  if (column === undefined) {
    return { line }
  }
  if (isPositiveSafeInteger(column) && (line > start.line || column > (start.column ?? 1))) {
    return { line, column }
  }
  return undefined
}

function rangeEndFor(start: LineColumnLocation, endLine?: string, endColumn?: string) {
  const rangeEnd = fileRangeEnd(
    start,
    Number(endLine),
    endColumn === undefined ? undefined : Number(endColumn)
  )
  return rangeEnd ? { rangeEnd } : {}
}

/** Parses `#L10`, `#L10C5`, `#L10-L20`, `#L10-20` and `#L10C5-L20C2`. */
export function parseLineHashFragment(hash: string): LineHashLocation | null {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash
  const match = /^L(\d+)(?:C(\d+))?(?:-L?(\d+)(?:C(\d+))?)?$/i.exec(trimmed)
  if (!match) {
    return null
  }
  const start = parseLineColumn(match[1], match[2])
  return start.line
    ? { line: start.line, column: start.column, ...rangeEndFor(start, match[3], match[4]) }
    : null
}

/** Splits a trailing `#L<line>` fragment off a plain path; other `#` stay filename characters. */
export function splitPathLineHash(
  pathText: string
): ({ pathText: string } & LineHashLocation) | null {
  const hashIndex = pathText.lastIndexOf('#')
  const location = hashIndex > 0 ? parseLineHashFragment(pathText.slice(hashIndex)) : null
  return location ? { pathText: pathText.slice(0, hashIndex), ...location } : null
}

export type LineColumnLocation = { line: number | null; column: number | null }

function parsePosition(digits: string | undefined): number | null {
  const position = Number(digits)
  return isPositiveSafeInteger(position) ? position : null
}

/** Editors take 1-based positions, so a 0 (or overflowing) line or column reads as absent. */
export function parseLineColumn(
  lineDigits: string | undefined,
  columnDigits: string | undefined
): LineColumnLocation {
  const line = parsePosition(lineDigits)
  return { line, column: line === null ? null : parsePosition(columnDigits) }
}

export function parseFileLinkLocation(value: string): ParsedFileLinkLocation | null {
  const match = /^(.*?)(?::(\d+)(?::(\d+))?(?:-(\d+)(?::(\d+))?)?)?$/.exec(value)
  const pathText = match?.[1]
  if (!pathText) {
    return null
  }
  // Why: pylint prints 0-based columns (`mod.py:1:0`); a 0 position must not hide the path.
  const { line, column } = parseLineColumn(match[2], match[3])
  return { pathText, line, column, ...rangeEndFor({ line, column }, match[4], match[5]) }
}

/** Parse location punctuation before decoding, so a %3A followed by digits stays in the filename. */
export function parseFileHrefLocation(
  rawPath: string,
  decodedPath: string
): ParsedFileLinkLocation {
  const parsed = parseFileLinkLocation(rawPath)
  const length = parsed ? rawPath.length - parsed.pathText.length : 0
  const pathText = length ? decodedPath.slice(0, -length) : ''
  if (!parsed || !pathText || pathText.endsWith('/') || pathText.endsWith('\\')) {
    return { pathText: decodedPath, line: null, column: null }
  }
  return { ...parsed, pathText }
}

/** Inverse of `parseFileLinkLocation`, including optional range endpoints. */
export function formatFileLinkLocation(location: {
  pathText: string
  line: number | null
  column?: number | null
  rangeEnd?: FileRangeEnd
}): string {
  if (location.line === null) {
    return location.pathText
  }
  const column = location.column == null ? '' : `:${location.column}`
  const end = location.rangeEnd
  const suffix = end ? `-${end.line}${end.column ? `:${end.column}` : ''}` : ''
  return `${location.pathText}:${location.line}${column}${suffix}`
}
