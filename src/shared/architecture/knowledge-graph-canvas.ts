import {
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from '../file-access/cross-platform-path'
import {
  graphEndpoints,
  type GraphEdge,
  type KnowledgeGraph,
  type KnowledgeGraphMatch
} from './understand-anything-graph'

export const MAX_IMPACT_FILES = 256
export const MAX_EXPANSIONS = 6
const INITIAL_NEIGHBORS = 6
const INITIAL_IMPACT_NODES = 18
export const MAX_CANVAS_NODES = 30
const MAX_EDGES = 60

export type CanvasQuery = {
  rootId?: string
  expanded?: string[]
  files?: string[][]
}

export type CanvasNode = Pick<KnowledgeGraphMatch, 'id' | 'type' | 'name' | 'filePath'> & {
  distance?: number
  via?: string
  hidden: number
}

export type KnowledgeCanvas = {
  nodes: CanvasNode[]
  edges: { from: string; to: string; type: string; both: boolean }[]
  truncated: boolean
  impact?: { unmatched: number[]; direct: number; indirect: number }
}

const dependencies = new Set([
  'imports',
  'exports',
  'inherits',
  'implements',
  'calls',
  'depends_on',
  'reads_from',
  'writes_to',
  'subscribes',
  'validates',
  'instance_of',
  'uses_token'
])

function traceImpact(graph: KnowledgeGraph, root: string, files: string[][]) {
  const key = (path: string) => normalizeRuntimePathForComparison(resolveRuntimePath(root, path))
  const paths = files.map((group) => group.map(key))
  const changed = new Set(paths.flat())
  const matched = new Set<string>()
  const distance = new Map<string, number>()
  const via = new Map<string, GraphEdge>()
  const counts: NonNullable<KnowledgeCanvas['impact']> = { unmatched: [], direct: 0, indirect: 0 }
  if (!changed.size) {
    return { distance, via, counts }
  }
  const symbols: string[] = []
  for (const node of graph.nodes.values()) {
    if (!node.filePath) {
      continue
    }
    const path = key(node.filePath)
    if (changed.has(path)) {
      matched.add(path)
      if (node.type === 'file') {
        distance.set(node.id, 0)
      } else {
        symbols.push(node.id)
      }
    }
  }
  for (const id of symbols) {
    distance.set(id, 0)
  }
  counts.unmatched = paths.flatMap((group, index) =>
    group.some((path) => matched.has(path)) ? [] : [index]
  )
  if (!distance.size) {
    return { distance, via, counts }
  }
  const callers = new Map<string, GraphEdge[]>()
  function add(id: string, edge: GraphEdge) {
    const list = callers.get(id) ?? []
    list.push(edge)
    callers.set(id, list)
  }
  for (const edge of graph.edges) {
    const { from, to } = graphEndpoints(edge)
    if (dependencies.has(edge.type) || edge.type === 'tested_by') {
      const test = edge.type === 'tested_by'
      add(test ? from : to, edge)
      if (edge.direction === 'bidirectional') {
        add(test ? to : from, edge)
      }
    }
  }
  // One multi-source BFS keeps the shortest chain to a changed file, even through cycles.
  for (const [id, depth] of distance) {
    for (const edge of callers.get(id) ?? []) {
      const caller = edge.source === id ? edge.target : edge.source
      if (!distance.has(caller)) {
        distance.set(caller, depth + 1)
        via.set(caller, edge)
        if (depth === 0) {
          counts.direct++
        } else {
          counts.indirect++
        }
      }
    }
  }
  return { distance, via, counts }
}

function initialImpactNodes({ distance, via }: ReturnType<typeof traceImpact>) {
  const visible = new Set<string>()
  // Keep evidence chains visible even when one changed file defines hundreds of symbols.
  if (distance.size > INITIAL_IMPACT_NODES) {
    for (const [id, edge] of via) {
      const parent = edge.source === id ? edge.target : edge.source
      if (visible.size + (visible.has(parent) ? 1 : 2) > INITIAL_IMPACT_NODES) {
        break
      }
      visible.add(parent)
      visible.add(id)
    }
  }
  for (const id of distance.keys()) {
    if (visible.size === INITIAL_IMPACT_NODES) {
      break
    }
    visible.add(id)
  }
  return visible
}

function initialNode(graph: KnowledgeGraph) {
  for (const step of graph.tour) {
    const id = step.nodeIds.find((candidate) => graph.nodes.has(candidate))
    if (id) {
      return id
    }
  }
  return graph.edges[0]?.source ?? graph.nodes.keys().next().value
}

export function knowledgeGraphCanvas(
  graph: KnowledgeGraph,
  root: string,
  query: CanvasQuery,
  focusNodes?: { id: string }[]
): KnowledgeCanvas {
  const impact = query.files ? traceImpact(graph, root, query.files) : undefined
  const visible = impact ? initialImpactNodes(impact) : new Set<string>()
  const links = new Set<GraphEdge>()
  const start = query.rootId ?? (focusNodes ? focusNodes[0]?.id : initialNode(graph))
  if (impact) {
    for (const id of visible) {
      const via = impact.via.get(id)
      if (via) {
        links.add(via)
      }
    }
  } else if (start && graph.nodes.has(start)) {
    visible.add(start)
    for (const { id } of focusNodes ?? []) {
      if (visible.size < MAX_CANVAS_NODES && graph.nodes.has(id)) {
        visible.add(id)
      }
    }
  }
  if (!visible.size) {
    return { nodes: [], edges: [], truncated: false, impact: impact?.counts }
  }

  function expand(id: string, limit: number) {
    const adjacent = graph.edges
      .filter((edge) => edge.source === id || edge.target === id)
      .sort((a, b) => b.weight - a.weight)
    for (const edge of adjacent) {
      if (visible.size >= limit) {
        break
      }
      const other = edge.source === id ? edge.target : edge.source
      if (!visible.has(other)) {
        visible.add(other)
        links.add(edge)
      }
    }
  }
  if (!impact && start && visible.has(start)) {
    expand(start, INITIAL_NEIGHBORS + 1)
  }
  for (const id of query.expanded ?? []) {
    if (visible.has(id)) {
      expand(id, Math.min(MAX_CANVAS_NODES, visible.size + INITIAL_NEIGHBORS))
    }
  }

  const hidden = new Map<string, Set<string>>()
  function hide(id: string, neighbor: string) {
    const ids = hidden.get(id) ?? new Set<string>()
    ids.add(neighbor)
    hidden.set(id, ids)
  }
  for (const edge of graph.edges) {
    const source = visible.has(edge.source)
    const target = visible.has(edge.target)
    if (source && target && edge.source !== edge.target) {
      links.add(edge)
    } else if (source && !target) {
      hide(edge.source, edge.target)
    } else if (target && !source) {
      hide(edge.target, edge.source)
    }
  }
  const edges: KnowledgeCanvas['edges'] = []
  const seen = new Set<string>()
  let truncated = false
  for (const edge of links) {
    const { from, to } = graphEndpoints(edge)
    const both = edge.direction === 'bidirectional'
    const pair = both && from > to ? [to, from] : [from, to]
    const key = JSON.stringify([...pair, edge.type, both])
    if (seen.has(key)) {
      continue
    }
    if (edges.length === MAX_EDGES) {
      truncated = true
      break
    }
    seen.add(key)
    edges.push({ from, to, type: edge.type, both })
  }
  const nodes = Array.from(visible, (id) => {
    const { name, type, filePath } = graph.nodes.get(id)!
    const edge = impact?.via.get(id)
    const via = edge?.source === id ? edge.target : edge?.source
    return {
      id,
      name,
      type,
      filePath,
      via: via && visible.has(via) ? via : undefined,
      distance: impact?.distance.get(id),
      hidden: hidden.get(id)?.size ?? 0
    }
  })
  if (impact && nodes.filter((node) => node.distance !== undefined).length < impact.distance.size) {
    truncated = true
  }
  return { nodes, edges, truncated, impact: impact?.counts }
}
