import type { Text } from '@codemirror/state'
import { MAX_EDITOR_SURROUNDING } from '../../../../../shared/editor/editor-inline-edit'

export function editorCodeWindow(doc: Text, from: number, to: number) {
  const start = doc.line(Math.max(1, doc.lineAt(from).number - 16))
  const end = doc.line(Math.min(doc.lines, doc.lineAt(to).number + 16))
  let left = Math.max(start.from, from - MAX_EDITOR_SURROUNDING)
  let right = Math.min(end.to, to + MAX_EDITOR_SURROUNDING)
  if (left > 0 && /[\uDC00-\uDFFF]/u.test(doc.sliceString(left, left + 1))) {
    left++
  }
  if (right < doc.length && /[\uD800-\uDBFF]/u.test(doc.sliceString(right - 1, right))) {
    right--
  }
  return { from: left, to: right }
}
