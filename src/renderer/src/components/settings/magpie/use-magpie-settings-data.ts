import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { publishMagpieAvailability } from '@/runtime/magpie/magpie-availability'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  setMagpieCachedValue
} from '@/runtime/magpie/magpie-query-cache'
import type {
  MagpieGatewayControlPlaneInfo,
  MagpieModelsResponse,
  MagpieQuotaEntry,
  MagpieQuotasResponse,
  MagpieStatusSnapshot,
  MagpieUsagePeriod,
  MagpieUsageSummary,
  MagpieWebControlPlaneInfo
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useMagpieAgentsData } from './use-magpie-agents-data'
import { useMagpieGroupsData } from './use-magpie-groups-data'
import { useMagpieLiveRefresh } from './use-magpie-live-refresh'
import { useMagpieProfilesData } from './use-magpie-profiles-data'

function toErrorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
}

function hydrateAndFetchSlice<T>(args: {
  target: RuntimeClientTarget
  sliceKey: string
  force: boolean
  loader: () => Promise<T>
  isCancelled: () => boolean
  onValue: (value: T) => void
  onError: (message: string | null, hadCached: boolean) => void
  onLoading: (loading: boolean) => void
}): void {
  const cached = getMagpieCachedValue<T>(args.target, args.sliceKey)
  if (cached !== null) {
    args.onValue(cached)
  }
  args.onLoading(args.force || cached === null)
  args.onError(null, cached !== null)
  void loadMagpieCached({
    target: args.target,
    sliceKey: args.sliceKey,
    force: args.force,
    loader: args.loader
  })
    .then((value) => {
      if (!args.isCancelled()) {
        args.onValue(value)
      }
    })
    .catch((cause: unknown) => {
      if (!args.isCancelled()) {
        args.onError(toErrorMessage(cause), cached !== null)
      }
    })
    .finally(() => {
      if (!args.isCancelled()) {
        args.onLoading(false)
      }
    })
}

async function runControlPlaneRpc<T>(
  target: RuntimeClientTarget,
  method: string,
  onSuccess: (result: T) => void,
  onBusyChange: (busy: boolean) => void
): Promise<void> {
  onBusyChange(true)
  try {
    const result = await callRuntimeRpc<T>(target, method, {})
    onSuccess(result)
  } catch (cause) {
    toast.error(toErrorMessage(cause))
  } finally {
    onBusyChange(false)
  }
}

export function useMagpieSettingsData(target: RuntimeClientTarget) {
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const [period, setPeriod] = useState<MagpieUsagePeriod>('today')

  const [status, setStatus] = useState<MagpieStatusSnapshot | null>(() =>
    getMagpieCachedValue<MagpieStatusSnapshot>(buildTarget(environmentId), 'status')
  )
  const [statusError, setStatusError] = useState<string | null>(null)
  const [statusLoading, setStatusLoading] = useState(() => status === null)

  const [usage, setUsage] = useState<MagpieUsageSummary | null>(() =>
    getMagpieCachedValue<MagpieUsageSummary>(buildTarget(environmentId), `usage:${period}`)
  )
  const [usageLoading, setUsageLoading] = useState(false)
  const [usageError, setUsageError] = useState<string | null>(null)

  const [quotas, setQuotas] = useState<MagpieQuotaEntry[] | null>(() =>
    getMagpieCachedValue<MagpieQuotaEntry[]>(buildTarget(environmentId), 'quotas')
  )
  const [quotasLoading, setQuotasLoading] = useState(false)
  const [quotasError, setQuotasError] = useState<string | null>(null)

  const [modelsResp, setModelsResp] = useState<MagpieModelsResponse | null>(() =>
    getMagpieCachedValue<MagpieModelsResponse>(buildTarget(environmentId), 'models')
  )
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState<string | null>(null)

  const [webBusy, setWebBusy] = useState(false)
  const [gatewayBusy, setGatewayBusy] = useState(false)
  const [refreshNonce, setRefreshNonce] = useState(0)

  const gatewayReachable = Boolean(status?.gateway.reachable)

  useEffect(() => {
    let cancelled = false
    const requestTarget = buildTarget(environmentId)
    hydrateAndFetchSlice<MagpieStatusSnapshot>({
      target: requestTarget,
      sliceKey: 'status',
      force: refreshNonce > 0,
      loader: () => callRuntimeRpc<MagpieStatusSnapshot>(requestTarget, 'magpie.status', {}),
      isCancelled: () => cancelled,
      onValue: (snapshot) => {
        setStatus(snapshot)
        publishMagpieAvailability(requestTarget, Boolean(snapshot.binary.found))
      },
      onError: (message, hadCached) => {
        setStatusError(message)
        if (message !== null) {
          if (!hadCached) {
            setStatus(null)
          }
          publishMagpieAvailability(requestTarget, false)
        }
      },
      onLoading: setStatusLoading
    })
    return () => {
      cancelled = true
    }
  }, [environmentId, refreshNonce])

  useEffect(() => {
    if (!gatewayReachable) {
      setQuotas(null)
      setModelsResp(null)
      return
    }
    let cancelled = false
    const requestTarget = buildTarget(environmentId)
    const force = refreshNonce > 0
    hydrateAndFetchSlice<MagpieQuotaEntry[]>({
      target: requestTarget,
      sliceKey: 'quotas',
      force,
      loader: async () =>
        (await callRuntimeRpc<MagpieQuotasResponse>(requestTarget, 'magpie.quotas', {})).quotas,
      isCancelled: () => cancelled,
      onValue: setQuotas,
      onError: (message) => setQuotasError(message),
      onLoading: setQuotasLoading
    })
    hydrateAndFetchSlice<MagpieModelsResponse>({
      target: requestTarget,
      sliceKey: 'models',
      force,
      loader: () => callRuntimeRpc<MagpieModelsResponse>(requestTarget, 'magpie.models', {}),
      isCancelled: () => cancelled,
      onValue: setModelsResp,
      onError: (message) => setModelsError(message),
      onLoading: setModelsLoading
    })
    return () => {
      cancelled = true
    }
  }, [environmentId, gatewayReachable, refreshNonce])

  useEffect(() => {
    if (!gatewayReachable) {
      setUsage(null)
      return
    }
    let cancelled = false
    const requestTarget = buildTarget(environmentId)
    hydrateAndFetchSlice<MagpieUsageSummary>({
      target: requestTarget,
      sliceKey: `usage:${period}`,
      force: refreshNonce > 0,
      loader: () => callRuntimeRpc<MagpieUsageSummary>(requestTarget, 'magpie.usage', { period }),
      isCancelled: () => cancelled,
      onValue: setUsage,
      onError: (message) => setUsageError(message),
      onLoading: setUsageLoading
    })
    return () => {
      cancelled = true
    }
  }, [environmentId, gatewayReachable, period, refreshNonce])

  const handleLiveStatus = useCallback(
    (snapshot: MagpieStatusSnapshot) => {
      setMagpieCachedValue(buildTarget(environmentId), 'status', snapshot)
      setStatus(snapshot)
    },
    [environmentId]
  )
  const handleLiveQuotas = useCallback(
    (nextQuotas: MagpieQuotaEntry[]) => {
      setMagpieCachedValue(buildTarget(environmentId), 'quotas', nextQuotas)
      setQuotas(nextQuotas)
    },
    [environmentId]
  )
  const handleLiveUsage = useCallback(
    (summary: MagpieUsageSummary) => {
      setMagpieCachedValue(buildTarget(environmentId), `usage:${period}`, summary)
      setUsage(summary)
    },
    [environmentId, period]
  )

  const live = useMagpieLiveRefresh({
    environmentId,
    gatewayReachable,
    period,
    onStatus: handleLiveStatus,
    onQuotas: handleLiveQuotas,
    onUsage: handleLiveUsage
  })

  const refresh = useCallback(() => {
    setRefreshNonce((value) => value + 1)
  }, [])

  const webRunning = Boolean(status?.web.running)

  const toggleWebControlPlane = useCallback(() => {
    const requestTarget = buildTarget(environmentId)
    return runControlPlaneRpc<MagpieWebControlPlaneInfo>(
      requestTarget,
      webRunning ? 'magpie.stopWeb' : 'magpie.startWeb',
      (nextWeb) => {
        setStatus((prev) => {
          const next = prev ? { ...prev, web: nextWeb } : prev
          if (next) {
            setMagpieCachedValue(requestTarget, 'status', next)
          }
          return next
        })
      },
      setWebBusy
    )
  }, [environmentId, webRunning])

  const gatewayManaged = Boolean(status?.gateway.managedByMio)

  const toggleGatewayControlPlane = useCallback(() => {
    return runControlPlaneRpc<MagpieGatewayControlPlaneInfo>(
      buildTarget(environmentId),
      gatewayManaged ? 'magpie.stopGateway' : 'magpie.startGateway',
      () => setRefreshNonce((value) => value + 1),
      setGatewayBusy
    )
  }, [environmentId, gatewayManaged])

  const agentsData = useMagpieAgentsData(target, refreshNonce)
  const profilesData = useMagpieProfilesData(target, refreshNonce, agentsData.setAgents)
  const groupsData = useMagpieGroupsData(target, refreshNonce, gatewayReachable, refresh)

  return {
    status,
    statusError,
    statusLoading,
    gatewayReachable,
    ...agentsData,
    ...profilesData,
    ...groupsData,
    period,
    setPeriod,
    usage,
    usageLoading,
    usageError,
    quotas,
    quotasLoading,
    quotasError,
    models: modelsResp?.models ?? null,
    modelsLoading,
    modelsError,
    webBusy,
    gatewayBusy,
    ...live,
    refresh,
    refreshNonce,
    toggleWebControlPlane,
    toggleGatewayControlPlane
  }
}
