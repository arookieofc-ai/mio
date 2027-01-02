import {
  buildExactLineChanges,
  splitDiffLines
} from '../../../../../src/shared/source-control/diff/line-diff'
import { buildMobileDiffChanges, type MobileDiffChange } from './mobile-diff-line-changes'

export type MobileDiffLineKind = 'context' | 'add' | 'delete'

export type MobileDiffLine = {
  kind: MobileDiffLineKind
  text: string
  oldLineNumber?: number
  newLineNumber?: number
}

const MAX_DIFF_CELLS = 200_000
const MAX_MOBILE_DIFF_LINES = 20_000
// The file tab has no truncation footer, so the marker row is its only notice.
const TRUNCATED_LINE: MobileDiffLine = {
  kind: 'context',
  text: '... diff truncated for mobile preview ...'
}

export function buildMobileDiffLines(
  originalContent: string,
  modifiedContent: string,
  options?: { ignoreTrimWhitespace?: boolean }
): { lines: MobileDiffLine[]; truncated: boolean } {
  const oneSided = originalContent === '' || modifiedContent === ''
  const limit = oneSided ? MAX_MOBILE_DIFF_LINES + 1 : undefined
  const originalLines = originalContent === '' ? [] : splitDiffLines(originalContent, limit)
  const modifiedLines = modifiedContent === '' ? [] : splitDiffLines(modifiedContent, limit)
  if (oneSided) {
    const count = originalLines.length + modifiedLines.length
    const changes =
      count === 0
        ? []
        : [
            {
              count,
              added: originalLines.length === 0,
              removed: modifiedLines.length === 0
            }
          ]
    const lines = buildChangeDiffLines(changes, originalLines, modifiedLines)
    const truncated = lines.length > MAX_MOBILE_DIFF_LINES
    if (truncated) {
      lines[MAX_MOBILE_DIFF_LINES] = TRUNCATED_LINE
    }
    return { lines, truncated }
  }
  // Desktop's diff hides leading/trailing-whitespace-only edits unless whitespace is shown.
  let originalKeys = originalLines
  let modifiedKeys = modifiedLines
  if (!oneSided && options?.ignoreTrimWhitespace) {
    if (originalLines.length === modifiedLines.length) {
      originalKeys = originalLines.slice()
      modifiedKeys = modifiedLines.slice()
      for (let index = 0; index < originalLines.length; index++) {
        const original = originalLines[index]
        const modified = modifiedLines[index]
        const key = original.trim()
        originalKeys[index] = key
        modifiedKeys[index] = original === modified ? key : modified.trim()
      }
    } else {
      originalKeys = originalLines.map((line) => line.trim())
      modifiedKeys = modifiedLines.map((line) => line.trim())
    }
  }
  const changes =
    (originalKeys.length + 1) * (modifiedKeys.length + 1) <= MAX_DIFF_CELLS
      ? buildExactLineChanges(originalKeys, modifiedKeys)
      : buildMobileDiffChanges(originalKeys, modifiedKeys)
  const lines = buildChangeDiffLines(changes, originalLines, modifiedLines)

  const truncated = lines.length > MAX_MOBILE_DIFF_LINES
  if (truncated) {
    lines[MAX_MOBILE_DIFF_LINES] = TRUNCATED_LINE
  }
  return { lines, truncated }
}

function buildChangeDiffLines(
  changes: Iterable<MobileDiffChange>,
  originalLines: string[],
  modifiedLines: string[]
): MobileDiffLine[] {
  const lines: MobileDiffLine[] = []
  let originalIndex = 0
  let modifiedIndex = 0
  for (const change of changes) {
    for (let i = 0; i < change.count; i += 1) {
      let line: MobileDiffLine
      if (change.removed) {
        line = {
          kind: 'delete',
          text: originalLines[originalIndex] ?? '',
          oldLineNumber: originalIndex + 1
        }
        originalIndex += 1
      } else if (change.added) {
        line = {
          kind: 'add',
          text: modifiedLines[modifiedIndex] ?? '',
          newLineNumber: modifiedIndex + 1
        }
        modifiedIndex += 1
      } else {
        line = {
          kind: 'context',
          text: modifiedLines[modifiedIndex] ?? '',
          oldLineNumber: originalIndex + 1,
          newLineNumber: modifiedIndex + 1
        }
        originalIndex += 1
        modifiedIndex += 1
      }
      lines.push(line)
      // One extra row distinguishes an exact fit from a truncated preview.
      if (lines.length > MAX_MOBILE_DIFF_LINES) {
        return lines
      }
    }
  }
  return lines
}
