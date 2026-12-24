import { useLocalSearchParams } from 'expo-router'
import { withWorkspaceRoute } from '../../../../src/navigation/workspace-route'
import {
  useWorkspaceExecutionHost,
  workspaceRouteParams
} from '../../../../src/navigation/workspace-execution-host'
import { firstParam } from '../../../../src/navigation/route-param-reader'
import {
  workspaceShellScreenRoute,
  shellScreenRouteKey
} from '../../../../src/mobile-web-shell/routing/shell-screen-route'
import { MobileWebShellScreen } from '../../../../src/mobile-web-shell/MobileWebShellScreen'
import { PageRouteUnavailableScreen } from '../../../../src/mobile-web-shell/presentation/PageRouteUnavailableScreen'

export default withWorkspaceRoute(function MobileBotItemsRoute() {
  const params = useLocalSearchParams<{
    hostId?: string | string[]
    worktreeId?: string | string[]
    restored?: string | string[]
  }>()
  const hostId = firstParam(params.hostId)
  const worktreeId = firstParam(params.worktreeId)
  const restored = firstParam(params.restored)
  const executionHost = useWorkspaceExecutionHost()
  const routeParams = {
    ...workspaceRouteParams(executionHost),
    ...(restored === '1' ? { restored } : {})
  }
  const route = workspaceShellScreenRoute(hostId, 'items', worktreeId, routeParams)
  if (route === null) {
    return <PageRouteUnavailableScreen hostId={hostId} />
  }
  // Key by route to dispose the old grant-bearing bridge.
  return <MobileWebShellScreen key={shellScreenRouteKey(route)} hostId={hostId} route={route} />
})
