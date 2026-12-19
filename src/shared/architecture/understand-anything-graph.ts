import type { GraphInfo, GraphNode, GraphEdge, KnowledgeGraph } from './knowledge-graph-schema'
export {
  parseKnowledgeGraph,
  type GraphNode,
  type GraphEdge,
  type KnowledgeGraph,
  type GraphInfo
} from './knowledge-graph-schema'
import type { KnowledgeCanvas } from './knowledge-graph-canvas'
import type { GraphGuide } from './knowledge-graph-guide'

export const KNOWLEDGE_GRAPH_PATH = '.ua/knowledge-graph.json'
export const DOMAIN_GRAPH_PATH = '.ua/domain-graph.json'
export const MAX_GRAPH_QUERY_LENGTH = 256
export const MAX_GRAPH_RESULTS = 50
export const RELATIONS_PER_PAGE = 25
export const MAX_GRAPH_QUESTION_LENGTH = 1500

export function isGraphArtifact(path: string) {
  return /^(?:\.ua|\.understand-anything)(?:\/|$)/.test(path)
}

export type GraphRevisionChanges = {
  ahead: number
  behind: number
  count: number
  paths: string[]
}

type GraphRelation = {
  nodeId: string
  name: string
  type: string
  direction: 'in' | 'out' | 'both'
  description?: string | null
}

export type KnowledgeGraphMatch = Pick<
  GraphNode,
  'id' | 'name' | 'type' | 'filePath' | 'lineRange' | 'summary'
> & {
  relations: GraphRelation[]
}

export type KnowledgeGraphDetail = GraphNode & {
  layers: string[]
  tour: { order: number; title: string }[]
  relations: GraphRelation[]
  relationCount: number
}

export type KnowledgeGraphGenerationProgress = {
  status: 'running'
  runId: string
  agent: 'codex' | 'claude'
  full: boolean
  phase?: number
  phaseCount?: number
  batch?: number
  batchCount?: number
}

export type KnowledgeGraphGenerationResult =
  | 'generated'
  | 'unchanged'
  | 'skill-missing'
  | 'write-permission-required'
  | 'canceled'
  | 'invalid'
  | 'failed'

export type KnowledgeGraphResponse = {
  canGenerate: boolean
  domain?: boolean
  generation?: KnowledgeGraphGenerationProgress
} & (
  | { status: 'missing' | 'invalid' | 'too-large' }
  | {
      status: 'ready'
      info: GraphInfo
      digest?: string
      guide?: GraphGuide
      embeddedDomain?: boolean
      results: KnowledgeGraphMatch[]
      total: number
      detail?: KnowledgeGraphDetail | null
      canvas?: KnowledgeCanvas
    }
)

export function matchScore(
  node: GraphNode,
  query: string,
  terms: string[],
  partial = false
): number {
  const name = node.name.toLowerCase()
  const id = node.id.toLowerCase()
  const path = node.filePath?.toLowerCase() ?? ''
  if (name === query || id === query || path === query) {
    return 100
  }
  if (name.startsWith(query)) {
    return 90
  }
  if (name.includes(query)) {
    return 80
  }
  const tags = [node.type, ...node.tags].join(' ').toLowerCase()
  const description = [node.summary, node.languageNotes, ...Object.values(node.domainMeta ?? {})]
    .join(' ')
    .toLowerCase()
  let score = 0
  for (const term of terms) {
    if (name.includes(term)) {
      score += 70
    } else if (path.includes(term) || id.includes(term)) {
      score += 50
    } else if (tags.includes(term)) {
      score += 30
    } else if (description.includes(term)) {
      score += 10
    } else if (!partial) {
      return 0
    }
  }
  return score / Math.max(terms.length, 1)
}

export function graphEndpoints(edge: GraphEdge) {
  return edge.direction === 'backward'
    ? { from: edge.target, to: edge.source }
    : { from: edge.source, to: edge.target }
}

function nodeRelations(graph: KnowledgeGraph, id: string, edges: GraphEdge[], limit?: number) {
  const relations: GraphRelation[] = []
  const seen = new Set<string>()
  for (const edge of edges.sort((a, b) => {
    if (a.type === 'flow_step' || b.type === 'flow_step') {
      return a.type === b.type ? a.weight - b.weight : a.type === 'flow_step' ? -1 : 1
    }
    return b.weight - a.weight
  })) {
    const source = edge.source === id
    const neighbor = graph.nodes.get(source ? edge.target : edge.source)!
    const outgoing = graphEndpoints(edge).from === id
    const direction = edge.direction === 'bidirectional' ? 'both' : outgoing ? 'out' : 'in'
    const key = JSON.stringify([neighbor.id, edge.type, direction])
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    relations.push({
      nodeId: neighbor.id,
      name: neighbor.name,
      type: edge.type,
      direction,
      description: limit ? undefined : edge.description
    })
    if (relations.length === limit) {
      break
    }
  }
  return relations
}

export function knowledgeGraphDetail(
  graph: KnowledgeGraph,
  id: string,
  offset = 0
): KnowledgeGraphDetail | null {
  const node = graph.nodes.get(id)
  if (!node) {
    return null
  }
  const edges = graph.edges.filter((edge) => edge.source === id || edge.target === id)
  const relations = nodeRelations(graph, id, edges)
  return {
    ...node,
    layers: graph.layers
      .filter((layer) => layer.nodeIds.includes(id))
      .map((layer) => layer.name || layer.id),
    tour: graph.tour
      .filter((step) => step.nodeIds.includes(id))
      .map(({ order, title }) => ({ order, title })),
    relations: relations.slice(offset, offset + RELATIONS_PER_PAGE),
    relationCount: relations.length
  }
}

export function searchKnowledgeGraph(
  graph: KnowledgeGraph,
  query: string,
  limit = 15
): { results: KnowledgeGraphMatch[]; total: number } {
  const needle = query.trim().toLowerCase().replaceAll('\\', '/')
  if (!needle) {
    return { results: [], total: 0 }
  }
  const terms = [...new Set(needle.split(/\s+/))]
  const matches: { node: GraphNode; score: number }[] = []
  for (const node of graph.nodes.values()) {
    const score = matchScore(node, needle, terms)
    if (score > 0) {
      matches.push({ node, score })
    }
  }
  matches.sort((a, b) => b.score - a.score)
  const selected = matches.slice(0, Math.max(0, Math.min(limit, MAX_GRAPH_RESULTS)))
  if (!selected.length) {
    return { results: [], total: matches.length }
  }
  const incident = new Map<string, GraphEdge[]>()
  for (const { node } of selected) {
    incident.set(node.id, [])
  }
  for (const edge of graph.edges) {
    incident.get(edge.source)?.push(edge)
    if (edge.target !== edge.source) {
      incident.get(edge.target)?.push(edge)
    }
  }
  const results = selected.map(({ node }): KnowledgeGraphMatch => {
    const { id, name, type, filePath, lineRange, summary } = node
    const relations = nodeRelations(graph, id, incident.get(id) ?? [], 3)
    return { id, name, type, filePath, lineRange, summary: summary.slice(0, 1024), relations }
  })
  return { results, total: matches.length }
}
