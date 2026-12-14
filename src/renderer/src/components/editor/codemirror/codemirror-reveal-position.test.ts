import { expect, it } from 'vitest'
import { mapLfPosition } from './codemirror-reveal-position'
import { computeRevealSelectionRange, createCodeMirrorEditorState } from './codemirror-view-state'

it('maps LF search positions onto CodeMirror lines split by lone CRs', () => {
  const source = '\uFEFFalpha\rbeta target\rgamma\nafter target\n'
  const state = createCodeMirrorEditorState(null, { doc: source })
  const positions = [
    [
      { line: 1, column: 12, lfPosition: true },
      { line: 2, column: 6 }
    ],
    [
      { line: 2, column: 7, lfPosition: true },
      { line: 4, column: 7 }
    ]
  ] as const

  for (const [search, model] of positions) {
    expect(mapLfPosition(source, search.line, search.column, search.lfPosition)).toEqual(model)
    const range = computeRevealSelectionRange(state.doc, model.line, model.column, 6)
    expect(state.sliceDoc(range.anchor, range.head)).toBe('target')
  }

  expect(mapLfPosition(source, 1, 12)).toEqual({
    line: 1,
    column: 12
  })
  expect(mapLfPosition(source, 9, 5, true)).toEqual({
    line: 9,
    column: 5
  })
})
