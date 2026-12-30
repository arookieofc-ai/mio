import { Transaction, type EditorState } from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
type SelectionSnapshot = Pick<EditorState, 'doc' | 'selection'>

export function canReplaceSelection(snapshot: SelectionSnapshot, state: EditorState) {
  return (
    !state.readOnly &&
    state.doc === snapshot.doc &&
    state.selection.eq(snapshot.selection) &&
    state.selection.ranges.length === 1 &&
    !state.selection.main.empty
  )
}

export function inlineEditTransaction(
  state: EditorState,
  snapshot: SelectionSnapshot,
  replacement: string
) {
  if (!canReplaceSelection(snapshot, state)) {
    return
  }
  const { from, to } = snapshot.selection.main
  return state.update({
    changes: { from, to, insert: replacement },
    selection: { anchor: from, head: from + replacement.length },
    annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.inlineEdit')],
    scrollIntoView: true
  })
}
