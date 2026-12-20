import type { CanvasNode } from '../../../../shared/architecture/knowledge-graph-canvas'

export function knowledgeGraphImpactPath(nodes: CanvasNode[], selected?: CanvasNode) {
  const route: CanvasNode[] = []
  let current = selected
  while (current && !route.includes(current)) {
    route.push(current)
    const via = current.via
    current = via ? nodes.find((item) => item.id === via) : undefined
  }
  return route
}
