import {
  CARD_HEIGHT,
  CARD_WIDTH,
  COLUMN_SPACING,
  pipelineMapLayout
} from '../automations/map/pipeline-map-layout'
import type { ProjectGraph } from '../../../../shared/architecture/project-graph'

export type RoutingScene = {
  boxes: Map<
    string,
    { x: number; y: number; cx: number; cy: number; width: number; height: number }
  >
  edges: { from: string; to: string; fromSide?: string; toSide?: string; via?: number[][] }[]
}

const ROW_SPACING = CARD_HEIGHT + 72

// React Flow fits the nodes alone. Reserve the outer turns of routed links on both axes.
export function architectureViewPadding({ boxes, edges }: RoutingScene) {
  const nodes = [...boxes.values()]
  const turns = edges.flatMap((edge) => edge.via ?? [])
  const padding = (start: number, end: number, axis: number) => {
    const overflow = Math.max(
      0,
      ...turns.map((point) => Math.max(start - point[axis], point[axis] - end))
    )
    return Math.max(0.15, (2 * (overflow + 12)) / (end - start))
  }
  return {
    x: padding(
      Math.min(...nodes.map((box) => box.x)),
      Math.max(...nodes.map((box) => box.x + box.width)),
      0
    ),
    y: padding(
      Math.min(...nodes.map((box) => box.y)),
      Math.max(...nodes.map((box) => box.y + box.height)),
      1
    )
  }
}

// Long or cyclic graphs use the spaces between rows for the horizontal segment of each route.
function gridRoutes(boxes: RoutingScene['boxes'], edges: RoutingScene['edges']) {
  return edges.map((edge, i) => {
    const a = boxes.get(edge.from)!,
      b = boxes.get(edge.to)!
    const offset = 18 + (i % 5) * 8
    if (a.x === b.x) {
      const direction = a.y < b.y ? 1 : -1
      const x = a.cx + direction * (a.width / 2 + offset)
      const side = direction === 1 ? 'right' : 'left'
      return {
        ...edge,
        fromSide: side,
        toSide: side,
        via: [
          [x, a.cy],
          [x, b.cy]
        ]
      }
    }
    const down = b.y > a.y || (a.y === b.y && b.x > a.x)
    const y = a.cy + (down ? 1 : -1) * (a.height / 2 + offset)
    const fromSide = down ? 'bottom' : 'top'
    if (a.y === b.y) {
      return {
        ...edge,
        fromSide,
        toSide: fromSide,
        via: [
          [a.cx, y],
          [b.cx, y]
        ]
      }
    }
    const left = b.x > a.x
    const x = b.cx + (left ? -1 : 1) * (b.width / 2 + offset)
    return {
      ...edge,
      fromSide,
      toSide: left ? 'left' : 'right',
      via: [
        [a.cx, y],
        [x, y],
        [x, b.cy]
      ]
    }
  })
}

export function layoutArchitecture(graph: ProjectGraph): RoutingScene {
  const edges = graph.dependencies.map(({ from, to }) => ({ from, to }))
  const linked = new Set(edges.flatMap(({ from, to }) => [from, to]))
  const incoming = new Set(edges.map((edge) => edge.to))
  const nodes = graph.modules.filter((mod) => linked.has(mod.id))
  const entry = nodes.filter((mod) => !incoming.has(mod.id)).map((mod) => mod.id)
  const positions = pipelineMapLayout({ nodes, edges, entry })
  const xs = [...positions.values()].map((point) => point.x)
  const ys = [...positions.values()].map((point) => point.y)
  const top = Math.min(0, ...ys)
  const below = positions.size ? Math.max(...ys) + CARD_HEIGHT + 60 : 0
  const isolated = graph.modules.filter((mod) => !linked.has(mod.id))
  const columns = Math.min(
    5,
    Math.max(1 + Math.max(0, ...xs) / COLUMN_SPACING, Math.ceil(Math.sqrt(isolated.length)))
  )
  isolated.forEach(({ id }, index) =>
    positions.set(id, {
      x: (index % columns) * COLUMN_SPACING,
      y: below + Math.floor(index / columns) * (CARD_HEIGHT + 46)
    })
  )
  const compact =
    nodes.length > 8 ||
    Math.max(...xs) > COLUMN_SPACING * 3 ||
    below > ROW_SPACING * 4 ||
    edges.length > nodes.length + 1
  if (compact) {
    const width = Math.min(5, Math.ceil(Math.sqrt(positions.size)))
    const order = [...positions.entries()].sort(([, a], [, b]) => a.y - b.y || a.x - b.x)
    order.forEach(([id], index) =>
      positions.set(id, {
        x: (index % width) * COLUMN_SPACING,
        y: top + Math.floor(index / width) * ROW_SPACING
      })
    )
  }
  const boxes: RoutingScene['boxes'] = new Map()
  for (const [id, point] of positions) {
    const x = point.x + 64,
      y = point.y - top + 64
    boxes.set(id, {
      x,
      y,
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      cx: x + CARD_WIDTH / 2,
      cy: y + CARD_HEIGHT / 2
    })
  }
  if (compact) {
    return { boxes, edges: gridRoutes(boxes, edges) }
  }
  const bottom = Math.max(...Array.from(boxes.values(), (box) => box.y + box.height))
  const routes = edges.map((edge, i) => {
    const a = boxes.get(edge.from)!
    const b = boxes.get(edge.to)!
    if (Math.abs(a.x - b.x) <= COLUMN_SPACING) {
      return edge
    }
    const forward = b.x > a.x
    const offset = 22 + (i % 4) * 8
    const start = a.cx + (forward ? 1 : -1) * (a.width / 2 + offset)
    const end = b.cx + (forward ? -1 : 1) * (b.width / 2 + offset)
    const y = a.cy + b.cy < bottom + 64 ? 64 - offset : bottom + offset
    return {
      ...edge,
      fromSide: forward ? 'right' : 'left',
      toSide: forward ? 'left' : 'right',
      via: [
        [start, a.cy],
        [start, y],
        [end, y],
        [end, b.cy]
      ]
    }
  })
  return { boxes, edges: routes }
}
