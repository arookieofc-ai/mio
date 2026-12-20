import type { GraphEdge, GraphNode, KnowledgeGraph } from './understand-anything-graph'

export const GRAPH_DIFF_PAGE_SIZE = 30
type Change = 'added' | 'removed' | 'modified'
type ChangeCounts = Record<Change, number>
type GraphDifference = {
  kind: 'nodes' | 'edges'
  change: Change
  name: string
  id?: string
  target?: { name: string; id?: string }
  type: string
  fields?: { key: string; before: string; after: string }[]
}

export type GraphComparison = {
  baseline: { digest: string; analyzedAt?: string; commit?: string; savedAt: number }
  nodes: ChangeCounts
  edges: ChangeCounts
  total: number
  offset: number
  items: GraphDifference[]
}

function changes(before: GraphNode | GraphEdge, after: GraphNode | GraphEdge) {
  const left = new Map(Object.entries(before))
  const right = new Map(Object.entries(after))
  const fields: NonNullable<GraphDifference['fields']> = []
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const from = JSON.stringify(left.get(key))
    const to = JSON.stringify(right.get(key))
    if (from !== to) {
      fields.push({ key, before: from?.slice(0, 320) ?? '—', after: to?.slice(0, 320) ?? '—' })
    }
  }
  return fields
}

function edgeKey(edge: GraphEdge) {
  return JSON.stringify([edge.source, edge.target, edge.type])
}

function edgeValue(edge: GraphEdge) {
  return JSON.stringify([edge.direction, edge.weight, edge.description])
}

// Match identical parallel edges first, then pair remaining records as edits.
function compareEdges(
  before: GraphEdge[],
  after: GraphEdge[],
  emit: (old?: GraphEdge, next?: GraphEdge) => void
) {
  const unmatched = new Map<string, GraphEdge[]>()
  const remaining: GraphEdge[] = []
  for (const edge of before) {
    const key = edgeKey(edge) + edgeValue(edge)
    const group = unmatched.get(key) ?? []
    group.push(edge)
    unmatched.set(key, group)
  }
  for (const edge of after) {
    const key = edgeKey(edge) + edgeValue(edge)
    if (!unmatched.get(key)?.pop()) {
      remaining.push(edge)
    }
  }
  const previous = new Map<string, GraphEdge[]>()
  for (const group of unmatched.values()) {
    for (const edge of group) {
      const key = edgeKey(edge)
      const list = previous.get(key) ?? []
      list.push(edge)
      previous.set(key, list)
    }
  }
  for (const edge of remaining) {
    emit(previous.get(edgeKey(edge))?.pop(), edge)
  }
  for (const group of previous.values()) {
    for (const edge of group) {
      emit(edge)
    }
  }
}

export function compareKnowledgeGraphs(
  before: KnowledgeGraph,
  after: KnowledgeGraph,
  offset = 0
): Omit<GraphComparison, 'baseline'> {
  const items: GraphDifference[] = []
  const nodes = { added: 0, removed: 0, modified: 0 }
  const edges = { added: 0, removed: 0, modified: 0 }
  let total = 0
  if (before === after) {
    return { nodes, edges, total, offset, items }
  }
  function inPage(counts: ChangeCounts, change: Change) {
    counts[change]++
    const index = total++
    return index >= offset && items.length < GRAPH_DIFF_PAGE_SIZE
  }
  for (const node of after.nodes.values()) {
    const old = before.nodes.get(node.id)
    if (old && JSON.stringify(old) === JSON.stringify(node)) {
      continue
    }
    const change = old ? 'modified' : 'added'
    if (inPage(nodes, change)) {
      items.push({
        kind: 'nodes',
        change,
        id: node.id,
        name: node.name,
        type: node.type,
        fields: old ? changes(old, node) : undefined
      })
    }
  }
  for (const node of before.nodes.values()) {
    if (!after.nodes.has(node.id) && inPage(nodes, 'removed')) {
      items.push({
        kind: 'nodes',
        change: 'removed',
        id: node.id,
        name: node.name,
        type: node.type
      })
    }
  }
  compareEdges(before.edges, after.edges, (old, next) => {
    const change = old && next ? 'modified' : old ? 'removed' : 'added'
    if (!inPage(edges, change)) {
      return
    }
    const { source, target, type } = (next ?? old)!
    const graph = next ? after : before
    items.push({
      kind: 'edges',
      change,
      type,
      name: graph.nodes.get(source)!.name,
      id: graph.nodes.get(source)!.id,
      target: { name: graph.nodes.get(target)!.name, id: graph.nodes.get(target)!.id },
      fields: old && next ? changes(old, next) : undefined
    })
  })
  return { nodes, edges, total, offset, items }
}
