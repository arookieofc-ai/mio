import { routeArchitecture } from './route-architecture'
import type { RoutingScene } from './architecture-layout'

self.onmessage = ({ data }: MessageEvent<RoutingScene>) => {
  self.postMessage(routeArchitecture(data))
}
