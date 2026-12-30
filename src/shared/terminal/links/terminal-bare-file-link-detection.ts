import { isKnownExtensionlessFilename } from '../../file-links/extensionless-filenames'
import {
  detectTerminalFileLinkRanges,
  terminalFileLinkRangesOverlap,
  toParsedTerminalFileLink,
  trimGluedNonAsciiProse,
  type DetectedTerminalFileLinkRange
} from './terminal-file-link-detection-ranges'
import type { ParsedTerminalFileLink, TerminalFileLinkReadings } from './terminal-links'

// Match VS Code separators except colon, which belongs to the existing line/column suffix parser.
const WORD_TOKEN_REGEX = /[^\s()[\]{}'",;<>|`]+/g

const BARE_FILENAME_PATTERN = /^[A-Za-z0-9_$][A-Za-z0-9._+$-]*$/
const BARE_LOCATION_BEFORE_CONTENT = /^([^:]+:\d+(?::\d+)?(?:-\d+(?::\d+)?)?):/
const BARE_R_SOURCE_REFERENCE_FILE = /^([^:#]+\.[Rr])#\d+(?![\p{L}\p{N}_#])/u
const MAX_BARE_FILENAME_TOKEN_LENGTH = 120

function looksLikeFilename(token: string): boolean {
  if (token.length < 2 || token.length > 100) {
    return false
  }
  if (!BARE_FILENAME_PATTERN.test(token)) {
    return false
  }
  if (/^\d+$/.test(token) || /^\$+[\d.]+$/.test(token)) {
    return false
  }
  if (token.includes('.')) {
    return !/^[.$]+$/.test(token)
  }
  return isKnownExtensionlessFilename(token)
}

function readBareFilenameLink(range: DetectedTerminalFileLinkRange): ParsedTerminalFileLink | null {
  const link = toParsedTerminalFileLink(range)
  return link && looksLikeFilename(link.pathText) ? link : null
}

// grep prints `file:line:match`; test only the prefix against other paths in the match text.
function readBareLocationPrefix(
  range: DetectedTerminalFileLinkRange
): DetectedTerminalFileLinkRange | null {
  const token = range.text.slice(0, MAX_BARE_FILENAME_TOKEN_LENGTH + 1)
  const location =
    BARE_LOCATION_BEFORE_CONTENT.exec(token)?.[1] ?? BARE_R_SOURCE_REFERENCE_FILE.exec(token)?.[1]
  return location
    ? { text: location, startIndex: range.startIndex, endIndex: range.startIndex + location.length }
    : null
}

// Reject obvious prose before filesystem probes while retaining common extensionless project filenames.
export function detectBareFilenameLinks(
  lineText: string,
  claimedRanges: readonly [number, number][]
): Pick<TerminalFileLinkReadings, 'links' | 'guesses'> {
  const links: ParsedTerminalFileLink[] = []
  const guesses: ParsedTerminalFileLink[] = []
  for (const range of detectTerminalFileLinkRanges(lineText, WORD_TOKEN_REGEX)) {
    const claimed = terminalFileLinkRangesOverlap(range, claimedRanges)
    // A claim from the token's first character also covers any grep location prefix.
    if (
      claimed &&
      terminalFileLinkRangesOverlap({ ...range, endIndex: range.startIndex + 1 }, claimedRanges)
    ) {
      continue
    }
    // Bound bare-file candidates before parsing; unbroken terminal blobs must not block hover interaction.
    if (!claimed && range.text.length <= MAX_BARE_FILENAME_TOKEN_LENGTH) {
      const unglued = trimGluedNonAsciiProse(range)
      const link = readBareFilenameLink(unglued ?? range)
      if (link) {
        // `console.log를` and `$` names are ambiguous; only the host's existence check may make them links.
        const readings = unglued || link.pathText.includes('$') ? guesses : links
        readings.push(link)
        continue
      }
    }

    const prefix = readBareLocationPrefix(range)
    if (!prefix || (claimed && terminalFileLinkRangesOverlap(prefix, claimedRanges))) {
      continue
    }
    const link = readBareFilenameLink(prefix)
    if (link && (link.line !== null || link.displayText === link.pathText)) {
      const readings = link.pathText.includes('$') ? guesses : links
      readings.push(link)
    }
  }
  return { links, guesses }
}
