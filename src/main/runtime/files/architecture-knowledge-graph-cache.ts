import { createHash } from 'node:crypto'
import {
  parseKnowledgeGraph,
  type KnowledgeGraph
} from '../../../shared/architecture/understand-anything-graph'

const GRAPH_CACHE_LIMIT = 8
const GRAPH_CACHE_PARSED_COST_LIMIT = 64 * 1024 * 1024
export type CachedGraph = { graph: KnowledgeGraph; digest: string; parsedCost: number }
export type GraphFile = CachedGraph & { buffer?: Buffer }
const graphCache = new Map<string, CachedGraph>()
let graphCacheParsedCost = 0

export function cachedGraph(key: string) {
  const file = graphCache.get(key)
  if (file) {
    graphCache.delete(key)
    graphCache.set(key, file)
  }
  return file
}

export function cacheGraph(key: string, file: GraphFile) {
  const cached = { graph: file.graph, digest: file.digest, parsedCost: file.parsedCost }
  const previous = graphCache.get(key)
  if (previous) {
    graphCacheParsedCost -= previous.parsedCost
  }
  graphCache.delete(key)
  graphCache.set(key, cached)
  graphCacheParsedCost += cached.parsedCost
  while (
    graphCache.size > GRAPH_CACHE_LIMIT ||
    graphCacheParsedCost > GRAPH_CACHE_PARSED_COST_LIMIT
  ) {
    const oldest = graphCache.keys().next().value
    if (oldest === undefined) {
      break
    }
    const removed = graphCache.get(oldest)
    graphCache.delete(oldest)
    graphCacheParsedCost -= removed?.parsedCost ?? 0
  }
}

export function graphFile(buffer: Buffer): GraphFile | null {
  try {
    const graph = parseKnowledgeGraph(new TextDecoder('utf-8', { fatal: true }).decode(buffer))
    return {
      graph,
      digest: createHash('sha256').update(buffer).digest('hex'),
      parsedCost: buffer.byteLength * 2,
      buffer
    }
  } catch {
    return null
  }
}
