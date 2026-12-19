import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { isArchitecturePath } from './project-graph'
import type { KnowledgeCanvas } from './knowledge-graph-canvas'

export const KNOWLEDGE_GRAPH_PATH = '.ua/knowledge-graph.json'
export const MAX_GRAPH_QUERY_LENGTH = 256
export const MAX_GRAPH_RESULTS = 50
export const RELATIONS_PER_PAGE = 25

const graphHeader = lazyZodSchema(() => {
  const collection = (limit: number) =>
    z.custom<unknown[]>((items) => Array.isArray(items) && items.length <= limit)
  return z.object({
    version: z.string().min(1).max(64),
    project: z.object({
      name: z.string().max(512),
      description: z.string().max(16_384).optional(),
      analyzedAt: z.string().max(128).optional(),
      gitCommitHash: z.string().max(128).optional()
    }),
    nodes: collection(50_000),
    edges: collection(150_000),
    layers: collection(10_000).nullish(),
    tour: collection(10_000).nullish(),
    analysis: z.object({ status: z.enum(['partial', 'complete']) }).optional()
  })
})

const graphNode = lazyZodSchema(() => {
  const line = z.number().int().positive().max(10_000_000)
  return z.object({
    id: z.string().min(1).max(1024),
    type: z.string().min(1).max(80),
    name: z.string().min(1).max(512),
    filePath: z
      .string()
      .transform((path) => path.replaceAll('\\', '/').replace(/^\.\//, ''))
      .refine(isArchitecturePath)
      .nullish(),
    lineRange: z
      .tuple([line, line])
      .refine(([start, end]) => start <= end)
      .nullish(),
    summary: z.string().max(16_384).default(''),
    tags: z.array(z.string().max(256)).max(128).default([]),
    complexity: z.enum(['simple', 'moderate', 'complex']).nullish(),
    languageNotes: z.string().max(16_384).nullish()
  })
})

const graphEdge = lazyZodSchema(() =>
  z.object({
    source: z.string().min(1).max(1024),
    target: z.string().min(1).max(1024),
    type: z.string().min(1).max(80),
    direction: z.enum(['forward', 'backward', 'bidirectional']).default('forward'),
    description: z.string().max(16_384).nullish(),
    weight: z.number().min(0).max(1).default(0.5)
  })
)

const layerSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(1024),
    name: z.string().max(512).optional(),
    nodeIds: z.array(z.string().max(1024)).max(50_000)
  })
)
const tourSchema = lazyZodSchema(() =>
  z.object({
    order: z.number().int().nonnegative(),
    title: z.string().max(512),
    nodeIds: z.array(z.string().max(1024)).max(50_000)
  })
)

type GraphNode = z.infer<typeof graphNode>
export type GraphEdge = z.infer<typeof graphEdge>
type GraphInfo = {
  version: string
  project: z.infer<typeof graphHeader>['project']
  nodeCount: number
  edgeCount: number
  layerCount: number
  tourCount: number
  partial: boolean
}

export type KnowledgeGraph = {
  info: GraphInfo
  nodes: Map<string, GraphNode>
  edges: GraphEdge[]
  layers: z.infer<typeof layerSchema>[]
  tour: z.infer<typeof tourSchema>[]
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
  generation?: KnowledgeGraphGenerationProgress
} & (
  | { status: 'missing' | 'invalid' | 'too-large' }
  | {
      status: 'ready'
      info: GraphInfo
      results: KnowledgeGraphMatch[]
      total: number
      detail?: KnowledgeGraphDetail | null
      canvas?: KnowledgeCanvas
    }
)

export function parseKnowledgeGraph(content: string): KnowledgeGraph {
  const graph = graphHeader.parse(JSON.parse(content))
  const nodes = new Map<string, GraphNode>()
  // Validate one record at a time so a malformed graph stops at the first invalid entry.
  for (const value of graph.nodes) {
    const node = graphNode.parse(value)
    if (nodes.has(node.id)) {
      throw new Error('Duplicate knowledge graph node')
    }
    nodes.set(node.id, node)
  }
  const edges = graph.edges.map((value) => {
    const edge = graphEdge.parse(value)
    if (!nodes.has(edge.source) || !nodes.has(edge.target)) {
      throw new Error('Unknown knowledge graph endpoint')
    }
    return edge
  })
  return {
    nodes,
    edges,
    layers: (graph.layers ?? []).map((layer) => layerSchema.parse(layer)),
    tour: (graph.tour ?? [])
      .map((step) => tourSchema.parse(step))
      .sort((a, b) => a.order - b.order),
    info: {
      version: graph.version,
      project: graph.project,
      nodeCount: nodes.size,
      edgeCount: edges.length,
      layerCount: graph.layers?.length ?? 0,
      tourCount: graph.tour?.length ?? 0,
      partial: graph.analysis?.status === 'partial'
    }
  }
}

function matchScore(node: GraphNode, query: string, terms: string[]): number {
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
  const description = [node.summary, node.languageNotes].join(' ').toLowerCase()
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
    } else {
      return 0
    }
  }
  return score / terms.length
}

export function graphEndpoints(edge: GraphEdge) {
  return edge.direction === 'backward'
    ? { from: edge.target, to: edge.source }
    : { from: edge.source, to: edge.target }
}

function nodeRelations(graph: KnowledgeGraph, id: string, edges: GraphEdge[], limit?: number) {
  const relations: GraphRelation[] = []
  const seen = new Set<string>()
  for (const edge of edges.sort((a, b) => b.weight - a.weight)) {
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
