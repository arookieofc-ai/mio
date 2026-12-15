import { useState } from 'react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { getLocalPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'
import { localPreflightContextKey } from '@/runtime/hosts/preflight/local-preflight-context-key'
import { useAppStore } from '@/store/index'
import type { SettingsHostScope } from '../../settings/host-scope/settings-host-scope'
import { NO_PICKED_HOST } from '../task-trackers/integration-card-connection'
import { useHostIntegrationConnection } from '../task-trackers/use-host-integration-connection'
import { PREFLIGHT_ADAPTER } from './source-control-host-adapters'
import { getPreflightIntegrationStatuses } from './integrations-pane-status'
import type { PreflightStatusHost } from '@/store/slices/preflight/preflight'
import type {
  PreflightIntegrationStatuses,
  PreflightRefreshProvider
} from './integrations-pane-status'

export type PreflightCardStatuses = {
  statuses: PreflightIntegrationStatuses
  unavailable: boolean
  unreachableNote?: string | null
  /** The host the shown status came from; null until a current answer exists. */
  host: PreflightStatusHost | null
  refresh: () => void
  refreshAfterWrite?: () => void
}

export type ReviewProviderCardProps = {
  hostScope?: SettingsHostScope
  pickedPreflight?: PreflightCardStatuses
}

export function usePickedPreflightCardStatuses(
  hostScope?: SettingsHostScope
): PreflightCardStatuses | undefined {
  const picked = useHostIntegrationConnection(hostScope ?? NO_PICKED_HOST, PREFLIGHT_ADAPTER)
  if (!hostScope) {
    return undefined
  }
  return {
    statuses: getPreflightIntegrationStatuses(picked.status, new Set()),
    unavailable: picked.unreachableNote !== null,
    unreachableNote: picked.unreachableNote,
    host: { target: hostScope.target, followsWorkspace: false },
    refresh: () => picked.recheck(),
    refreshAfterWrite: () => picked.recheck({ supersedePending: true })
  }
}

export function usePreflightCardStatuses(
  provider: PreflightRefreshProvider,
  pickedPreflight?: PreflightCardStatuses
): PreflightCardStatuses {
  const preflightStatus = useAppStore((s) => s.preflightStatus)
  const preflightStatusChecked = useAppStore((s) => s.preflightStatusChecked)
  const preflightStatusContextKey = useAppStore((s) => s.preflightStatusContextKey)
  const preflightStatusError = useAppStore((s) => s.preflightStatusError)
  const preflightStatusLoading = useAppStore((s) => s.preflightStatusLoading)
  const refreshPreflightStatus = useAppStore((s) => s.refreshPreflightStatus)
  const preflightStatusHost = useAppStore((s) => s.preflightStatusHost)
  const expectedPreflightContextKey = useAppStore((s) =>
    localPreflightContextKey(getLocalPreflightContext(s))
  )
  const mountedRef = useMountedRef()
  const [refreshing, setRefreshing] = useState(false)
  const refreshingProviders: ReadonlySet<PreflightRefreshProvider> = refreshing
    ? new Set<PreflightRefreshProvider>([provider])
    : new Set<PreflightRefreshProvider>()
  const preflightCurrent = preflightStatusContextKey === expectedPreflightContextKey
  const unavailable =
    !preflightStatusLoading &&
    preflightStatusChecked &&
    preflightCurrent &&
    preflightStatusError !== null
  const statusInput =
    !preflightStatusLoading && preflightStatusChecked && preflightCurrent && !unavailable
      ? preflightStatus
      : null

  if (pickedPreflight) {
    return pickedPreflight
  }

  const refresh = (): void => {
    setRefreshing(true)
    void refreshPreflightStatus({ force: true, wakeWslDistro: true }).finally(() => {
      if (mountedRef.current) {
        setRefreshing(false)
      }
    })
  }

  return {
    statuses: getPreflightIntegrationStatuses(statusInput, refreshingProviders),
    unavailable,
    // Why not cleared while loading: a same-host Re-check must not remount the card mid-edit.
    host: preflightStatusChecked && preflightCurrent ? preflightStatusHost : null,
    refresh
  }
}
