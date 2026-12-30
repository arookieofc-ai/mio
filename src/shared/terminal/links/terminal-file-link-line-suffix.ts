import { parseLineColumn } from '../../file-links/file-link-location'
import type { ParsedTerminalFileLink } from './terminal-links'

// Python tracebacks print `File "path", line 42` (as VS Code reads, microsoft/vscode#40468); PyYAML
// `in "path", line 12, column 5`; Gradle `Build file 'path' line: 6`; other tools print `"path":12:4`.
// Why the lookahead: in compact JSON (`{"src/a.ts":95,"b"`, `:87.5`, `:12e3}`) the number is a value, not a line.
const QUOTED_LINE_SUFFIX_REGEX =
  /["'](?:(?:, line | line: )(\d+)(?:,? col(?:umn)? (\d+)(?!\w))?|:(\d+)(?::(\d+))?(?=[:,]?(?:[\s;)\]}]|$)))/y
const JSON_KEY_OPEN_PREFIX_REGEX = /[{,]\s*$/
const JSON_VALUE_AFTER_NUMBER_REGEX = /^\s*[,}]/

function oneBasedColumnDigits(zeroBasedDigits: string | undefined): string | undefined {
  return zeroBasedDigits === undefined ? undefined : String(Number(zeroBasedDigits) + 1)
}

function withQuotedLineSuffix(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  if (link.line !== null) {
    return link
  }
  QUOTED_LINE_SUFFIX_REGEX.lastIndex = link.endIndex
  const match = QUOTED_LINE_SUFFIX_REGEX.exec(lineText)
  if (!match) {
    return link
  }
  const location = parseLineColumn(match[1] ?? match[3], match[2] ?? match[4])
  if (location.line === null) {
    return link
  }
  // Why: spaced JSON (`{"src/a.ts":95, "dist/b.js":4}`) has a single `:number` after `{` or `,`, not a file line.
  if (
    match[3] !== undefined &&
    location.column === null &&
    JSON_KEY_OPEN_PREFIX_REGEX.test(lineText.slice(0, Math.max(0, link.startIndex - 1))) &&
    JSON_VALUE_AFTER_NUMBER_REGEX.test(lineText.slice(QUOTED_LINE_SUFFIX_REGEX.lastIndex))
  ) {
    return link
  }
  return { ...link, ...location }
}

// .NET prints `Program.cs:line 12`, bash `a.sh: line 12`, Perl `a.pl line 12`, PHP `a.php on line 12`,
// JSHint `a.js: line 12, col 5`; Maven's javac prints `Foo.java:[12,5]` and kotlinc `A.kt: (12, 5)`
// (as VS Code reads); webpack prints `ERROR in ./a.js 12:5-9` with a 0-based column, so only its line is read.
const TOOL_LINE_SUFFIX_REGEX =
  /(?:: ?| on | )line (\d+)(?:,? col(?:umn)? (\d+)(?!\w))?(?!\w)|:\[(\d+)(?:,(\d+))?\]|: \((\d+), (\d+)\)| (\d+):\d+(?=[-\s]|$)| \((\d+):(\d+)\)/y
const LINE_WORD = ':line'

function withToolLineSuffix(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  if (link.line !== null) {
    return link
  }
  // Why: growing a spaced path (`C:\My App\a.cs:line 12`) takes `:line` into its last word.
  const swallowed = link.pathText.endsWith(LINE_WORD) ? LINE_WORD.length : 0
  TOOL_LINE_SUFFIX_REGEX.lastIndex = link.endIndex - swallowed
  const match = TOOL_LINE_SUFFIX_REGEX.exec(lineText)
  const location = parseLineColumn(
    match?.[1] ?? match?.[3] ?? match?.[5] ?? match?.[7] ?? match?.[8],
    match?.[2] ?? match?.[4] ?? match?.[6] ?? oneBasedColumnDigits(match?.[9])
  )
  return location.line === null ? link : { ...withoutPathSuffix(link, swallowed), ...location }
}

function withoutPathSuffix(link: ParsedTerminalFileLink, length: number): ParsedTerminalFileLink {
  return {
    ...link,
    pathText: link.pathText.slice(0, link.pathText.length - length),
    endIndex: link.endIndex - length,
    displayText: link.displayText.slice(0, link.displayText.length - length)
  }
}

// MSVC, MSBuild and dotnet build print `path(line,col):`; Nim `path(line, col) Error:`, FreePascal
// `path(line,col) Error:`, and GHC a multi-line span as `path:(line,col)-(line,col)`. The path scanner
// may keep `(line` (it stops before `,` or `)`), so read from the paren and require the `):`,
// `) Severity:` or `)-(line,col)` these tools always print.
const PAREN_LINE_SWALLOWED_REGEX = /\(\d+(?:-\d+)?(?:\)[A-Za-z_]\w*\((?:\)-?)?)?$/
const PAREN_LINE_SUFFIX_REGEX =
  /:?\((\d+)(?:-\d+)?(?:, ?(\d+)(?:-\d+|,\d+,\d+)?)?\)(?: ?:| (?=[A-Z][a-z]+:)|-\(\d+,\d+\)|(?=(?:[A-Za-z_]\w*|<\w+>)\(\))|(?<=\.[A-Za-z][\w+]*\(\d+(?:, ?\d+)?\))(?=\]?\s*$))|,(\d+)\|(\d+)\):/my

function withParenLineSuffix(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  if (link.line !== null) {
    return link
  }
  const swallowed = PAREN_LINE_SWALLOWED_REGEX.exec(link.pathText)?.[0].length ?? 0
  PAREN_LINE_SUFFIX_REGEX.lastIndex = link.endIndex - swallowed
  const match = PAREN_LINE_SUFFIX_REGEX.exec(lineText)
  const location = parseLineColumn(match?.[1], match?.[2])
  return location.line === null ? link : { ...withoutPathSuffix(link, swallowed), ...location }
}

const LINE_END_LOCATION_REGEX = /\((\d+):(\d+)\)\s*$/
const MESSAGE_SEPARATOR = ': '
const PRETTIER_MESSAGE_SEPARATOR = ': SyntaxError: '

type LineEndLocation = {
  lineDigits: string
  columnDigits: string
}

function readLineEndLocation(lineText: string): LineEndLocation | null {
  const match = LINE_END_LOCATION_REGEX.exec(lineText)
  return match ? { lineDigits: match[1], columnDigits: match[2] } : null
}

function withMessageLocationSuffix(
  link: ParsedTerminalFileLink,
  lineText: string,
  lineEnd: LineEndLocation | null
): ParsedTerminalFileLink {
  if (link.line !== null || !lineEnd || !lineText.startsWith(MESSAGE_SEPARATOR, link.endIndex)) {
    return link
  }
  const isPrettierError = lineText.startsWith(PRETTIER_MESSAGE_SEPARATOR, link.endIndex)
  const location = parseLineColumn(
    lineEnd.lineDigits,
    isPrettierError ? lineEnd.columnDigits : oneBasedColumnDigits(lineEnd.columnDigits)
  )
  return location.line === null ? link : { ...link, ...location }
}

const R_PATH_REGEX = /\.r$/i
const R_SRCREF_LINE_SUFFIX_REGEX = /#(\d+)(?![\p{L}\p{N}_#])/uy

function withRSourceReferenceLine(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  if (link.line !== null || !R_PATH_REGEX.test(link.pathText)) {
    return link
  }
  R_SRCREF_LINE_SUFFIX_REGEX.lastIndex = link.endIndex
  const location = parseLineColumn(R_SRCREF_LINE_SUFFIX_REGEX.exec(lineText)?.[1], undefined)
  return location.line === null ? link : { ...link, ...location }
}

/** Read the line and column a tool prints right after a link path, when the path itself carried none. */
export function withTerminalLineSuffix(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  const lineEnd = readLineEndLocation(lineText)
  let resolved = withQuotedLineSuffix(link, lineText)
  resolved = withParenLineSuffix(resolved, lineText)
  resolved = withToolLineSuffix(resolved, lineText)
  resolved = withMessageLocationSuffix(resolved, lineText, lineEnd)
  return withRSourceReferenceLine(resolved, lineText)
}
