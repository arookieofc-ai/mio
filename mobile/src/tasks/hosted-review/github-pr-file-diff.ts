import {
  buildPrefixSuffixChanges,
  splitDiffLines
} from '../../../../src/shared/source-control/diff/line-diff'

export type GitHubPrFileDiffLine = {
  key: string
  kind: 'context' | 'added' | 'removed'
  oldLineNumber?: number
  newLineNumber?: number
  text: string
}

export type GitHubPrFileDiffPreview = {
  lines: GitHubPrFileDiffLine[]
  totalLineCount: number
}

const EXACT_DIFF_CELL_LIMIT = 160_000

export function buildGitHubPrFileDiffPreview(
  originalContent: string | undefined,
  modifiedContent: string | undefined,
  maxLines = Number.POSITIVE_INFINITY
): GitHubPrFileDiffPreview {
  const original = splitDiffLines(originalContent)
  const modified = splitDiffLines(modifiedContent)
  const changes = buildPrefixSuffixChanges(original, modified, EXACT_DIFF_CELL_LIMIT)
  const limit = Math.max(0, Math.floor(maxLines))
  const lines: GitHubPrFileDiffLine[] = []
  let oldIndex = 0
  let newIndex = 0
  let totalLineCount = 0
  for (const change of changes) {
    const visible = Math.min(change.count, limit - totalLineCount)
    for (let offset = 0; offset < visible; offset++) {
      const index = totalLineCount + offset
      const oldLineNumber = oldIndex + offset + 1
      const newLineNumber = newIndex + offset + 1
      if (change.removed) {
        lines.push({
          key: `${index}:removed:${oldLineNumber}`,
          kind: 'removed',
          oldLineNumber,
          text: original[oldIndex + offset]
        })
      } else if (change.added) {
        lines.push({
          key: `${index}:added:${newLineNumber}`,
          kind: 'added',
          newLineNumber,
          text: modified[newIndex + offset]
        })
      } else {
        lines.push({
          key: `${index}:context:${oldLineNumber}:${newLineNumber}`,
          kind: 'context',
          oldLineNumber,
          newLineNumber,
          text: modified[newIndex + offset]
        })
      }
    }
    oldIndex += change.added ? 0 : change.count
    newIndex += change.removed ? 0 : change.count
    totalLineCount += change.count
  }
  return { lines, totalLineCount }
}
