import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { isArchitecturePath } from './project-graph'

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
  const line = z.number().int().nonnegative().max(10_000_000)
  const labels = z.array(z.string().max(2048)).max(128).optional()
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
      .refine(([start, end]) => start <= end && (start > 0 || end === 0))
      .nullish(),
    summary: z.string().max(16_384).default(''),
    tags: z.array(z.string().max(256)).max(128).default([]),
    complexity: z.enum(['simple', 'moderate', 'complex']).nullish(),
    languageNotes: z.string().max(16_384).nullish(),
    domainMeta: z
      .object({
        entities: labels,
        businessRules: labels,
        crossDomainInteractions: labels,
        entryPoint: z.string().max(2048).optional(),
        entryType: z.string().max(80).optional()
      })
      .nullish()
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
    description: z.string().max(16_384).nullish(),
    nodeIds: z.array(z.string().max(1024)).max(50_000)
  })
)
const tourSchema = lazyZodSchema(() =>
  z.object({
    order: z.number().int().nonnegative(),
    title: z.string().max(512),
    description: z.string().max(16_384).nullish(),
    languageLesson: z.string().max(16_384).nullish(),
    nodeIds: z.array(z.string().max(1024)).max(50_000)
  })
)

export type GraphNode = z.infer<typeof graphNode>
export type GraphEdge = z.infer<typeof graphEdge>
export type GraphInfo = {
  version: string
  project: z.infer<typeof graphHeader>['project']
  nodeCount: number
  edgeCount: number
  layerCount: number
  tourCount: number
  partial: boolean
}

export type GraphNodeSearchIndex = {
  name: string
  id: string
  path: string
  tags: string
  description: string
}

export type KnowledgeGraph = {
  info: GraphInfo
  nodes: Map<string, GraphNode>
  edges: GraphEdge[]
  adjacency: Map<string, GraphEdge[]>
  searchIndex: Map<string, GraphNodeSearchIndex>
  layers: z.infer<typeof layerSchema>[]
  tour: z.infer<typeof tourSchema>[]
}

function normalizeSearchText(value: unknown) {
  return String(value).toLowerCase()
}

function searchIndexForNode(node: GraphNode): GraphNodeSearchIndex {
  return {
    name: normalizeSearchText(node.name),
    id: normalizeSearchText(node.id),
    path: normalizeSearchText(node.filePath ?? ''),
    tags: normalizeSearchText([node.type, ...node.tags].join(' ')),
    description: normalizeSearchText(
      [node.summary, node.languageNotes, ...Object.values(node.domainMeta ?? {})].join(' ')
    )
  }
}

export function parseKnowledgeGraph(content: string): KnowledgeGraph {
  const graph = graphHeader.parse(JSON.parse(content))
  const nodes = new Map<string, GraphNode>()
  // Validate one record at a time so a malformed graph stops at the first invalid entry.
  for (const value of graph.nodes) {
    const node = graphNode.parse(value)
    // Understand Domain uses [0, 0] for a step whose implementing lines are unknown.
    if (node.lineRange?.[0] === 0) {
      if (node.type !== 'step') {
        throw new Error('Invalid knowledge graph line range')
      }
      delete node.lineRange
    }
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
  const adjacency = new Map<string, GraphEdge[]>()
  const searchIndex = new Map<string, GraphNodeSearchIndex>()
  for (const node of nodes.values()) {
    adjacency.set(node.id, [])
    searchIndex.set(node.id, searchIndexForNode(node))
  }
  for (const edge of edges) {
    adjacency.get(edge.source)!.push(edge)
    if (edge.target !== edge.source) {
      adjacency.get(edge.target)!.push(edge)
    }
  }
  for (const edgesForNode of adjacency.values()) {
    edgesForNode.sort((a, b) => {
      if (a.type === 'flow_step' || b.type === 'flow_step') {
        return a.type === b.type ? a.weight - b.weight : a.type === 'flow_step' ? -1 : 1
      }
      return b.weight - a.weight
    })
  }
  return {
    nodes,
    edges,
    adjacency,
    searchIndex,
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
