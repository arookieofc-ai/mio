import { expect, it } from 'vitest'
import { pruneKnowledgeGraphPositions } from './KnowledgeGraphCanvas'

it('retains positions for visible nodes and drops removed nodes', () => {
  const positions = new Map([
    ['kept', { x: 10, y: 20 }],
    ['removed', { x: 30, y: 40 }]
  ])

  const pruned = pruneKnowledgeGraphPositions(positions, new Set(['kept', 'new']))

  expect(pruned).toEqual(new Map([['kept', { x: 10, y: 20 }]]))
  expect(positions).toHaveLength(2)
})
