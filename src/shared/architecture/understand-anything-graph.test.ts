import { expect, it } from 'vitest'
import { knowledgeGraphCanvas } from './knowledge-graph-canvas'
import { compareKnowledgeGraphs } from './knowledge-graph-diff'
import { graphDomains } from './knowledge-graph-guide'
import { parseGraphAnswer } from './knowledge-graph-question'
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

it('matches parallel relationships before classifying edits and ignores array ordering', () => {
  const edge = { source: file.id, target: engine.id, type: 'calls' }
  const first = parse(
    [file, engine],
    [
      { ...edge, weight: 0.1 },
      { ...edge, weight: 0.8 }
    ]
  )
  const second = parse(
    [engine, file],
    [
      { ...edge, weight: 0.8 },
      { ...edge, weight: 0.2 }
    ]
  )
  expect(compareKnowledgeGraphs(first, second)).toMatchObject({
    total: 1,
    edges: { added: 0, removed: 0, modified: 1 },
    items: [{ fields: [{ key: 'weight', before: '0.1', after: '0.2' }] }]
  })
})

it('keeps baseline identities on removed nodes and relationships', () => {
  const removedSource = { id: 'removed-source', type: 'file', name: 'old.ts' }
  const removedTarget = { id: 'removed-target', type: 'class', name: 'OldClass' }
  const baseline = parse(
    [removedSource, removedTarget, { id: 'kept', type: 'file', name: 'kept.ts' }],
    [{ source: removedSource.id, target: removedTarget.id, type: 'calls' }]
  )
  const current = parse([{ id: 'kept', type: 'file', name: 'kept.ts' }])

  expect(compareKnowledgeGraphs(baseline, current)).toMatchObject({
    nodes: { added: 0, removed: 2, modified: 0 },
    edges: { added: 0, removed: 1, modified: 0 },
    items: [
      { kind: 'nodes', change: 'removed', id: removedSource.id, name: removedSource.name },
      { kind: 'nodes', change: 'removed', id: removedTarget.id, name: removedTarget.name },
      {
        kind: 'edges',
        change: 'removed',
        id: removedSource.id,
        name: removedSource.name,
        target: { id: removedTarget.id, name: removedTarget.name }
      }
    ]
  })
})

it('orders domain steps by ascending weight with stable ties and treats [0,0] as unavailable', () => {
  const graph = parse(
    [
      { id: 'domain', type: 'domain', name: 'Checkout' },
      { id: 'flow', type: 'flow', name: 'Pay' },
      ...['a', 'b', 'c'].map((id) => ({ id, type: 'step', name: id, lineRange: [0, 0] }))
    ],
    [
      { source: 'domain', target: 'flow', type: 'contains_flow' },
      { source: 'flow', target: 'c', type: 'flow_step', weight: 0.9 },
      { source: 'flow', target: 'b', type: 'flow_step', weight: 0.3 },
      { source: 'flow', target: 'a', type: 'flow_step', weight: 0.3 }
    ]
  )
  expect(graphDomains(graph, 0, 'b').nodes.map((node) => node.id)).toEqual([
    'domain',
    'flow',
    'b',
    'a',
    'c'
  ])
  expect(graph.nodes.get('a')?.lineRange).toBeUndefined()
})

it('only accepts citations into the submitted evidence and ignores agent-provided paths', () => {
  const refs = [{ id: 'known', name: 'Search', filePath: 'src/search.ts' }]
  expect(
    parseGraphAnswer('{"answer":"Search","sources":[1,1],"filePath":"../secret"}', refs)
  ).toEqual({
    answer: 'Search',
    sources: [{ id: 'known', name: 'Search', filePath: 'src/search.ts' }]
  })
  expect(() => parseGraphAnswer('{"answer":"Search","sources":[1,2]}', refs)).toThrow()
})

it('matches the pre-rename path using host casing and traces callers once across a dependency cycle', () => {
  const graph = parse(
    [engine, file, concept, { id: 'other', type: 'class', name: 'Other' }],
    [
      { source: engine.id, target: file.id, type: 'calls', direction: 'backward' },
      { source: file.id, target: concept.id, type: 'depends_on', direction: 'bidirectional' },
      { source: engine.id, target: concept.id, type: 'imports' },
      { source: 'other', target: engine.id, type: 'related' }
    ]
  )
  const query = { files: [['src/new.ts', 'SRC/search.ts'], ['missing.ts']] }
  const canvas = knowledgeGraphCanvas(graph, 'D:/repo', query)
  expect(canvas.impact).toEqual({ unmatched: [1], direct: 1, indirect: 1 })
  expect(canvas.nodes.map(({ id, distance, via }) => [id, distance, via])).toEqual([
    [engine.id, 0, undefined],
    [file.id, 1, engine.id],
    [concept.id, 2, file.id]
  ])
  expect(knowledgeGraphCanvas(graph, '/repo', query).nodes).toEqual([])
})

it('rejects unsafe source locations before returning any graph results', () => {
  for (const filePath of ['../other', 'src\\..\\other', 'C:\\other', '/etc/other', '//host/path']) {
    expect(() => parse([{ ...engine, filePath }])).toThrow()
  }
  expect(() => parse([{ ...engine, lineRange: [0, 1] }])).toThrow()
  expect(() => parse([{ ...engine, lineRange: [3, 2] }])).toThrow()
})
