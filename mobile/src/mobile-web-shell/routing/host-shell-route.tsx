import { useLocalSearchParams } from 'expo-router'
import { firstParam } from '../../navigation/route-param-reader'
import { MobileWebShellScreen } from '../MobileWebShellScreen'
import { PageRouteUnavailableScreen } from '../presentation/PageRouteUnavailableScreen'
import { shellScreenRoute, shellScreenRouteKey } from './shell-screen-route'

type HostShellRouteOptions = {
  page: 'accounts' | 'automations' | 'mcp' | 'tasks'
  queryKey?: 'new' | 'taskSource'
  keyByRoute?: boolean
}

export function createHostShellRoute({
  page,
  queryKey,
  keyByRoute = false
}: HostShellRouteOptions) {
  return function HostShellRoute() {
    const params = useLocalSearchParams<Record<string, string | string[] | undefined>>()
    const hostId = firstParam(params.hostId)
    const queryValue = queryKey ? firstParam(params[queryKey]) : ''
    const route = hostId
      ? shellScreenRoute({
          pathname: `/h/${encodeURIComponent(hostId)}/${page}`,
          ...(queryKey && queryValue !== '' ? { params: { [queryKey]: queryValue } } : {})
        })
      : null
    if (!route) {
      return <PageRouteUnavailableScreen hostId={hostId} />
    }
    return (
      <MobileWebShellScreen
        key={keyByRoute ? shellScreenRouteKey(route) : hostId}
        hostId={hostId}
        route={route}
      />
    )
  }
}
