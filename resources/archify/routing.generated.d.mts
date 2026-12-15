type Box = { x: number; y: number; cx: number; cy: number; width: number; height: number }
type Edge = { from: string; to: string }
export function createRouter(
  boxes: Map<string, Box>,
  connections: Edge[]
): {
  pathFor(edge: Edge): { d: string; points: [number, number][] }
}
