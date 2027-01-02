import {
  hasPathSeparator,
  LOCAL_PATH_CHAR,
  LOCAL_PATH_FOLDER_MARK,
  LOCAL_PATH_LOCATION,
  trimTerminalPathBoundaryPunctuation,
  type DetectedTerminalFileLinkRange
} from './terminal-file-link-detection-ranges'

const PATH_WORD_CHAR = String.raw`[\p{L}\p{N}\p{M}._-]`
const RELATIVE_WORD_ROOT = String.raw`${PATH_WORD_CHAR}+[\\/]`
// Why: relative paths starting with a language folder (`C#/Program.cs`, `F#\App.fs`) carry `#` in their first segment, matching `LOCAL_PATH_FOLDER_MARK`.
const LANGUAGE_FOLDER_ROOT = String.raw`(?<!${PATH_WORD_CHAR})[CFJQ]#[\\/]`
// Why an ASCII boundary: `psql:/a.sql:12` ends a word in `l:`, not drive L; CJK prose (`见C:\a.ts`) still starts a drive.
const ASCII_WORD_CHAR = '[A-Za-z0-9_]'
const LOCAL_PATH_ROOTS = String.raw`~[\\/]|[\\/]|\.{1,2}[\\/]|(?<!${ASCII_WORD_CHAR})[A-Za-z]:[\\/]|${LANGUAGE_FOLDER_ROOT}|${RELATIVE_WORD_ROOT}`

// Skip long non-path words in one match, leaving the last character for a drive like 见C:\.
const SKIP_NON_PATH_WORD = String.raw`${PATH_WORD_CHAR}{32,}(?=${PATH_WORD_CHAR})`

// Match separator paths with optional :line:col or #L10 fragment; preserve route punctuation (app/(shop)/[id]), Japanese middle dots and tildes without swallowing prose.
// Why: Go's module cache spells a capital as `!` + lowercase (`github.com/!burnt!sushi/toml`); a drive (`cjs.js!c:\a.css`) is never escaped.
// Also keep ISO-8601 timestamp tails (including fractional seconds and offsets like `:30:00.123-05:00`) intact before any `:line:col` suffix.
const LOCAL_PATH_TIMESTAMP_TAIL = String.raw`(?<=\d{4}-\d\d-\d\d[Tt_]\d\d):\d\d(?::\d\d(?:\.\d+)?)?(?:[Zz]|[+-]\d\d:?\d\d)`
const LOCAL_PATH_BODY = String.raw`${LOCAL_PATH_CHAR}*(?:(?:!(?![a-z]:[\\/])[a-z]|${LOCAL_PATH_FOLDER_MARK}|${LOCAL_PATH_TIMESTAMP_TAIL})${LOCAL_PATH_CHAR}*)*${LOCAL_PATH_LOCATION}`
// Why: only a Windows host reads URL-style `/E:/…` (rendered Markdown) as one drive path; POSIX keeps `/a:/b` as a `:` list.
const WINDOWS_ROOTED_DRIVE_ROOT = String.raw`\/[A-Za-z]:\/`
// Why: a UNC host or share may end in `$` (`\\wsl$`, `\\server\C$`); elsewhere `$` stays shell text (`$HOME`, `$Recycle.Bin`).
const UNC_ROOT_SEGMENT = String.raw`[\p{L}\p{N}\p{M}._-]+(?:\$(?=[\\/]|(?!${LOCAL_PATH_CHAR})))?`
const WINDOWS_UNC_ROOT = String.raw`[\\/]{2}${UNC_ROOT_SEGMENT}[\\/]${UNC_ROOT_SEGMENT}`
// Why: Rust tools (Codex, cargo) print canonicalized Win32 verbatim paths (`\\?\C:\a.rs`, `\\?\UNC\srv\share`).
const WINDOWS_VERBATIM_ROOT = String.raw`\\\\\?\\(?:UNC\\${UNC_ROOT_SEGMENT}\\${UNC_ROOT_SEGMENT}|[A-Za-z]:\\)`

function localPathRegex(roots: string): RegExp {
  return new RegExp(`((?:${roots})${LOCAL_PATH_BODY})|${SKIP_NON_PATH_WORD}`, 'gu')
}

export const LOCAL_PATH_REGEX = localPathRegex(LOCAL_PATH_ROOTS)
export const WINDOWS_HOST_LOCAL_PATH_REGEX = localPathRegex(
  `${WINDOWS_VERBATIM_ROOT}|${WINDOWS_UNC_ROOT}|${WINDOWS_ROOTED_DRIVE_ROOT}|${LOCAL_PATH_ROOTS}`
)

export function isInsideUriScheme(lineText: string, range: DetectedTerminalFileLinkRange): boolean {
  if (range.text.includes('://')) {
    return true
  }
  // Why: local-path matching can start at the `//host/path` portion of a URL.
  const followsSchemeSlashes = lineText.endsWith('://', range.startIndex)
  if (!followsSchemeSlashes && !range.text.startsWith('//')) {
    return false
  }
  const colonIndex = range.startIndex - (followsSchemeSlashes ? 3 : 1)
  if (lineText[colonIndex] !== ':') {
    return false
  }
  // Why: read back only to the scheme's nearest letter; scanning the whole `a:b:c` list is quadratic.
  let index = colonIndex - 1
  while (index >= 0 && /[0-9+.-]/.test(lineText[index])) {
    index -= 1
  }
  return index >= 0 && /[A-Za-z]/.test(lineText[index])
}

const SCOPE_MARK_BOUNDARY_PATTERN = /[\s\p{Ps}\p{Pi}"'`]/u
// Why: a scope is a word name; rooted ranges after `@` (`@/lib/u` aliases, `@./x`, `@C:\x`) are never scoped packages.
const SCOPE_NAME_ROOT_REGEX = new RegExp(String.raw`^(?!\.)${RELATIVE_WORD_ROOT}`, 'u')

export function readScopedPackageRange(
  lineText: string,
  range: DetectedTerminalFileLinkRange
): DetectedTerminalFileLinkRange | null {
  const markIndex = range.startIndex - 1
  if (lineText[markIndex] !== '@') {
    return null
  }
  const before = lineText[markIndex - 1]
  if (
    (before !== undefined && !SCOPE_MARK_BOUNDARY_PATTERN.test(before)) ||
    !SCOPE_NAME_ROOT_REGEX.test(range.text)
  ) {
    return null
  }
  return { text: `@${range.text}`, startIndex: markIndex, endIndex: range.endIndex }
}

const GO_CAPITAL_ESCAPE_REGEX = /!(?=[a-z])/

// Why: loader chains (`cjs.js!src/a.css`), plugin suffixes (`a.css!css`) and prose (`out.txt!done`) glue `!` + lowercase like a Go escape; the host keeps the reading that exists.
export function readGoEscapeSplitRanges(
  range: DetectedTerminalFileLinkRange
): DetectedTerminalFileLinkRange[] {
  const pieces = range.text.split(GO_CAPITAL_ESCAPE_REGEX)
  if (pieces.length === 1) {
    return []
  }
  const ranges: DetectedTerminalFileLinkRange[] = []
  let pieceStart = range.startIndex
  for (const piece of pieces) {
    const pieceRange = trimTerminalPathBoundaryPunctuation(piece, pieceStart)
    if (pieceRange && hasPathSeparator(pieceRange.text)) {
      ranges.push(pieceRange)
    }
    pieceStart += piece.length + 1
  }
  return ranges
}

const WORD_GLUED_DRIVE_PATTERN = new RegExp(String.raw`^${ASCII_WORD_CHAR}[A-Za-z]:[\\/]$`)

// Why: a flag can glue onto a drive (`-IC:\include\a.h`), so the `X:` the root boundary skipped stays a reading the host settles.
// An earlier match's `X:` (`/usr/bin:/bin`) is a list separator, not a skipped drive.
export function readWordGluedDriveRange(
  lineText: string,
  range: DetectedTerminalFileLinkRange,
  previousMatchEndIndex: number
): DetectedTerminalFileLinkRange | null {
  const driveStart = range.startIndex - 2
  if (
    driveStart < Math.max(1, previousMatchEndIndex) ||
    !WORD_GLUED_DRIVE_PATTERN.test(lineText.slice(driveStart - 1, range.startIndex + 1))
  ) {
    return null
  }
  return {
    text: lineText.slice(driveStart, range.startIndex) + range.text,
    startIndex: driveStart,
    endIndex: range.endIndex
  }
}
