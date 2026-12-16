import {
  buildExactLineChanges,
  buildPrefixSuffixChanges
} from '../../source-control/diff/line-diff'
import {
  MAX_EDIT_DIFF_CELLS,
  splitEditContent,
  type NativeChatEditLine
} from './native-chat-edit-model'

/** Line numbers locate the supplied contents; they are file positions only when callers pass whole files. */
export function editLinesFromContents(
  originalContent: string,
  modifiedContent: string,
  maxLines = Number.POSITIVE_INFINITY
): { lines: NativeChatEditLine[]; truncated: boolean } {
  const { lines: original, truncated: clippedOriginal } = splitEditContent(originalContent)
  const { lines: modified, truncated: clippedModified } = splitEditContent(modifiedContent)
  const changes =
    original.length * modified.length <= MAX_EDIT_DIFF_CELLS
      ? buildExactLineChanges(original, modified)
      : buildPrefixSuffixChanges(original, modified)
  const lines: NativeChatEditLine[] = []
  let oldIndex = 0
  let newIndex = 0
  for (const change of changes) {
    const kind = change.removed ? 'del' : change.added ? 'add' : 'context'
    const count = Math.min(change.count, maxLines - lines.length)
    for (let offset = 0; offset < count; offset++) {
      lines.push({
        kind,
        text: change.added ? modified[newIndex + offset]! : original[oldIndex + offset]!,
        oldLineNumber: change.added ? null : oldIndex + offset + 1,
        newLineNumber: change.removed ? null : newIndex + offset + 1
      })
    }
    if (count < change.count) {
      return { lines, truncated: true }
    }
    oldIndex += change.added ? 0 : change.count
    newIndex += change.removed ? 0 : change.count
  }
  return { lines, truncated: clippedOriginal || clippedModified }
}
