import { EditorState } from '@codemirror/state'
import { expect, it } from 'vitest'
import { createEditorLiveRanges } from './editor-live-ranges'

it('follows the selected text through edits and detaches when the enclosing block is replaced', () => {
  const ranges = createEditorLiveRanges()
  const id = ranges.track({ from: 2, to: 5 })
  const state = EditorState.create({ doc: 'a foo z' })
  const moved = state.update({
    changes: [
      { from: 0, insert: '😀\n' },
      { from: 2, insert: '(' },
      { from: 3, to: 4, insert: 'l' },
      { from: 5, insert: ')' }
    ]
  })
  ranges.update(moved.changes)
  const range = ranges.get(id)!
  expect(moved.state.doc.sliceString(range.from, range.to)).toBe('flo')
  const replaced = moved.state.update({ changes: { from: 5, to: 10, insert: '(bar)' } })
  ranges.update(replaced.changes)
  expect(ranges.get(id)).toBeUndefined()
  ranges.update(replaced.changes.invert(moved.state.doc))
  expect(ranges.get(id)).toBeUndefined()
})
