import type { PipelineGraph } from '../../../../../shared/automations/automation-pipeline'

export type MapGraph = Pick<PipelineGraph, 'nodes' | 'edges' | 'entry'>
export const CARD_WIDTH = 216
export const CARD_HEIGHT = 112
export const COLUMN_SPACING = CARD_WIDTH + 96
export const MAP_FIT_OPTIONS = { minZoom: 0.05, maxZoom: 1, padding: 0.15 }

// Ignore DFS back edges when ranking columns so repair routes can return to earlier steps.
export function pipelineMapLayout(graph: {
  nodes: readonly { id: string }[]
  edges: readonly { from: string; to: string }[]
  entry: readonly string[]
}) {
  const outgoing = new Map<string, string[]>(graph.nodes.map(({ id }) => [id, []]))
  for (const { from, to } of graph.edges) {
    if (outgoing.has(to)) {
      outgoing.get(from)?.push(to)
    }
  }
  const seen = new Set<string>()
  const order: string[] = []
  function visit(id: string) {
    if (seen.has(id) || !outgoing.has(id)) {
      return
    }
    seen.add(id)
    outgoing.get(id)?.forEach(visit)
    order.push(id)
  }
  graph.entry.forEach(visit)
  graph.nodes.forEach(({ id }) => visit(id))
  const rank = new Map<string, number>()
  for (const id of order.toReversed()) {
    const column = rank.get(id) ?? 0
    rank.set(id, column)
    for (const to of outgoing.get(id) ?? []) {
      if (seen.has(to) && to !== id) {
        rank.set(to, Math.max(column + 1, rank.get(to) ?? 0))
      }
    }
    seen.delete(id)
  }
  const columns = new Map<number, string[]>()
  for (const { id } of graph.nodes) {
    const column = rank.get(id) ?? 0
    const peers = columns.get(column) ?? []
    peers.push(id)
    columns.set(column, peers)
  }
  const positions = new Map<string, { x: number; y: number }>()
  for (const [column, peers] of columns) {
    peers.forEach((id, row) =>
      positions.set(id, {
        x: column * COLUMN_SPACING,
        y: (row - (peers.length - 1) / 2) * (CARD_HEIGHT + 46)
      })
    )
  }
  return positions
}
