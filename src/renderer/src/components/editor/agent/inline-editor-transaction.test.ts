import { EditorState, type Transaction } from '@codemirror/state'
import { history, undo } from '@codemirror/commands'
import { expect, test } from 'vitest'
import { inlineEditTransaction } from './inline-editor-transaction'

test('a proposed edit is bound to the selected document, and undo restores the preceding unsaved edit', () => {
  const initial = EditorState.create({ doc: 'a', extensions: history() })
  const state = initial.update({
    changes: { from: 1, insert: 'b' },
    selection: { anchor: 2, head: 1 },
    userEvent: 'input.type'
  }).state
  const changed = state.update({ changes: { from: 0, to: 1, insert: 'z' } }).state
  expect(inlineEditTransaction(changed, state, 'c')).toBeUndefined()
  expect(
    inlineEditTransaction(state.update({ selection: { anchor: 0, head: 1 } }).state, state, 'c')
  ).toBeUndefined()

  let applied = inlineEditTransaction(state, state, 'c\nd')!.state
  expect(applied.doc.toString()).toBe('ac\nd')
  const dispatch = (tr: Transaction) => {
    applied = tr.state
  }
  expect(undo({ state: applied, dispatch })).toBe(true)
  expect(applied.doc.toString()).toBe('ab')
  expect(undo({ state: applied, dispatch })).toBe(true)
  expect(applied.doc.toString()).toBe('a')
})
