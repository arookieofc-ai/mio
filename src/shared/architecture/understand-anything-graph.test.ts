import { expect, it } from 'vitest'
import {
  knowledgeGraphDetail,
  parseKnowledgeGraph,
  searchKnowledgeGraph
} from './understand-anything-graph'

const engine = {
  id: 'class:src/search.ts:SearchEngine',
  name: 'SearchEngine',
  type: 'class',
  filePath: '.\\src\\search.ts',
  lineRange: [27, 65],
  tags: ['index'],
  summary: '查询项目图谱',
  complexity: 'moderate'
}
const file = { id: 'file:src/search.ts', type: 'file', name: 'search.ts', summary: 'SearchEngine' }
const concept = { id: 'concept:search', type: 'concept', name: 'Search' }

function parse(nodes: unknown[], edges: unknown[] = []) {
  return parseKnowledgeGraph(
    JSON.stringify({
      version: '1.0.0',
      project: { name: 'demo' },
      nodes,
      edges,
      layers: [{ id: 'core', nodeIds: [engine.id] }],
      tour: [{ order: 2, title: 'Search flow', nodeIds: [engine.id] }],
      analysis: { status: 'partial' }
    })
  )
}

it('preserves source positions and resolves forward, backward and bidirectional edges from the match', () => {
  const graph = parse(
    [file, engine, concept],
    [
      { source: file.id, target: engine.id, type: 'contains', direction: 'forward', weight: 0.8 },
      { source: engine.id, target: file.id, type: 'contains', direction: 'backward', weight: 0.5 },
      {
        source: concept.id,
        target: engine.id,
        type: 'implements',
        direction: 'backward',
        weight: 1
      },
      {
        source: engine.id,
        target: file.id,
        type: 'related',
        direction: 'bidirectional',
        weight: 0.2
      }
    ]
  )
  expect(graph.info).toMatchObject({ nodeCount: 3, edgeCount: 4, layerCount: 1, partial: true })
  const { results, total } = searchKnowledgeGraph(graph, 'searchengine', 1)
  expect(total).toBe(2)
  expect(results).toMatchObject([
    {
      id: engine.id,
      filePath: 'src/search.ts',
      lineRange: [27, 65],
      relations: [
        { name: 'Search', type: 'implements', direction: 'out' },
        { name: 'search.ts', type: 'contains', direction: 'in' },
        { name: 'search.ts', type: 'related', direction: 'both' }
      ]
    }
  ])
  expect(searchKnowledgeGraph(graph, 'INDEX 图谱 src\\search.ts').total).toBe(1)
  expect(searchKnowledgeGraph(graph, 'index missing').total).toBe(0)
  expect(knowledgeGraphDetail(graph, engine.id, 1)).toMatchObject({
    layers: ['core'],
    tour: [{ order: 2, title: 'Search flow' }],
    relationCount: 3,
    relations: [
      { nodeId: file.id, direction: 'in' },
      { nodeId: file.id, direction: 'both' }
    ]
  })
  expect(knowledgeGraphDetail(graph, 'removed')).toBeNull()
})

it('rejects ambiguous node identities and dangling endpoints', () => {
  expect(() => parse([engine, engine])).toThrow()
  expect(() => parse([file], [{ source: file.id, target: engine.id, type: 'contains' }])).toThrow()
})

it('rejects unsafe source locations before returning any graph results', () => {
  for (const filePath of ['../other', 'src\\..\\other', 'C:\\other', '/etc/other', '//host/path']) {
    expect(() => parse([{ ...engine, filePath }])).toThrow()
  }
  expect(() => parse([{ ...engine, lineRange: [0, 1] }])).toThrow()
  expect(() => parse([{ ...engine, lineRange: [3, 2] }])).toThrow()
})
