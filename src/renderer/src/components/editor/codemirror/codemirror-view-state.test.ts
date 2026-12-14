import { EditorSelection, EditorState, type Transaction } from '@codemirror/state'
import { history, redo, undo } from '@codemirror/commands'
import { expect, test } from 'vitest'
import { discardCodeMirrorHistory } from '../model-lifetime/retention/editor-view-state-cache'
import { createCodeMirrorEditorState, retainCodeMirrorHistory } from './codemirror-view-state'
import { codeMirrorFileText, syncFileFormat } from './codemirror-file-format'

const owner = { fileId: 'project::source.ts', fileKey: 'local', viewStateKey: 'source-tab' }
const extensions = [history(), EditorState.allowMultipleSelections.of(true)]

test('first-line edits and clearing a CRLF file preserve its BOM outside editor offsets', () => {
  let state = createCodeMirrorEditorState(null, { doc: '\uFEFFalpha\r\nbeta' })
  expect(state.doc.toString()).toBe('alpha\nbeta')
  state = state.update({ changes: { from: 0, insert: 'Z' } }).state
  expect(codeMirrorFileText(state)).toBe('\uFEFFZalpha\r\nbeta')
  state = state.update({ changes: { from: 0, to: state.doc.length } }).state
  expect(codeMirrorFileText(state)).toBe('')
  state = state.update({ effects: syncFileFormat(state, '') }).state
  state = state.update({ changes: { from: 0, insert: 'x\ny' } }).state
  expect(codeMirrorFileText(state)).toBe('\uFEFFx\r\ny')
  state = state.update({ effects: syncFileFormat(state, 'x\ny') }).state
  expect(codeMirrorFileText(state)).toBe('x\ny')
  state = state.update({ effects: syncFileFormat(state, '\uFEFFx\ny') }).state
  expect(codeMirrorFileText(state)).toBe('\uFEFFx\ny')
})

test('switching back to a source tab restores its selections and undo and redo history', () => {
  const original = EditorState.create({ doc: 'old\r\nold', extensions })
  const edited = original.update({
    changes: [
      { from: 0, to: 3, insert: 'new' },
      { from: 4, to: 7, insert: 'new' }
    ],
    selection: EditorSelection.create([EditorSelection.cursor(3), EditorSelection.cursor(7)])
  }).state
  retainCodeMirrorHistory(edited, owner)

  let restored = createCodeMirrorEditorState(owner, { doc: 'new\r\nnew', extensions })
  expect(restored.selection.ranges.map(({ head }) => head)).toEqual([3, 7])
  const dispatch = ({ state }: Transaction) => {
    restored = state
  }
  expect(undo({ state: restored, dispatch })).toBe(true)
  expect(restored.doc.toString()).toBe('old\nold')

  retainCodeMirrorHistory(restored, owner)
  restored = createCodeMirrorEditorState(owner, { doc: 'old\r\nold', extensions })
  expect(redo({ state: restored, dispatch })).toBe(true)
  expect(restored.doc.toString()).toBe('new\nnew')
})

test('retained edits cannot undo a changed file, another owner, or a closed tab', () => {
  const initial = EditorState.create({ doc: 'a', extensions })
  const edited = initial.update({ changes: { from: 0, to: 1, insert: 'b' } }).state

  retainCodeMirrorHistory(edited, owner)
  let restored = createCodeMirrorEditorState(
    { ...owner, fileKey: 'remote' },
    { doc: 'b', extensions }
  )
  const dispatch = ({ state }: Transaction) => {
    restored = state
  }
  expect(undo({ state: restored, dispatch })).toBe(false)

  restored = createCodeMirrorEditorState(owner, { doc: 'external edit', extensions })
  expect(undo({ state: restored, dispatch })).toBe(false)
  expect(restored.doc.toString()).toBe('external edit')

  retainCodeMirrorHistory(edited, owner)
  discardCodeMirrorHistory(owner.fileId)
  restored = createCodeMirrorEditorState(owner, { doc: 'b', extensions })
  expect(undo({ state: restored, dispatch })).toBe(false)
})
