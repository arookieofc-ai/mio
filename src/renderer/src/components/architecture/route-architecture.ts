import { createRouter } from '../../../../../resources/archify/routing.generated.mjs'
import type { RoutingScene } from './architecture-layout'
export function routeArchitecture({ boxes, edges }: RoutingScene) {
  const router = createRouter(boxes, edges)
  return edges.map((edge) => router.pathFor(edge).d)
}
