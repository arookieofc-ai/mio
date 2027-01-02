import { Redirect, useLocalSearchParams } from 'expo-router'
import { firstParam } from '../../navigation/route-param-reader'

export function MobileSourceControlTabRedirect({ tab }: { tab: 'history' | 'pr' }) {
  const params = useLocalSearchParams<{
    hostId?: string | string[]
    worktreeId?: string | string[]
    name?: string | string[]
    origin?: string | string[]
    executionHost?: string | string[]
  }>()
  return (
    <Redirect
      href={{
        pathname: '/h/[hostId]/source-control/[worktreeId]',
        params: {
          hostId: firstParam(params.hostId),
          worktreeId: firstParam(params.worktreeId),
          name: firstParam(params.name),
          origin: firstParam(params.origin),
          executionHost: firstParam(params.executionHost),
          tab
        }
      }}
    />
  )
}
