import { useCallback, useEffect, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  MAGPIE_CACHE_LIVE_TTL_MS,
  setMagpieCachedValue
} from '@/runtime/magpie/magpie-query-cache'
import type {
  MagpieRequestEntry,
  MagpieRequestWindow,
  MagpieRequestsResponse
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const REQUEST_LIMIT = 50

function toErrorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
}

export function useMagpieRequestsData(
  target: RuntimeClientTarget,
  refreshNonce: number,
  liveRefresh: boolean,
  liveTick: number
) {
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const [window, setWindow] = useState<MagpieRequestWindow>('1h')
  const [requests, setRequests] = useState<MagpieRequestEntry[] | null>(() =>
    getMagpieCachedValue<MagpieRequestEntry[]>(buildTarget(environmentId), `requests:${window}`)
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [localRefreshNonce, setLocalRefreshNonce] = useState(0)

  useEffect(() => {
    let cancelled = false
    const requestTarget = buildTarget(environmentId)
    const sliceKey = `requests:${window}`
    const cached = getMagpieCachedValue<MagpieRequestEntry[]>(requestTarget, sliceKey)
    if (cached) {
      setRequests(cached)
    }
    const force = refreshNonce > 0 || localRefreshNonce > 0
    setLoading(force || cached === null)
    setError(null)
    void loadMagpieCached({
      target: requestTarget,
      sliceKey,
      ttlMs: MAGPIE_CACHE_LIVE_TTL_MS,
      force,
      loader: async () =>
        (
          await callRuntimeRpc<MagpieRequestsResponse>(requestTarget, 'magpie.requests', {
            window,
            limit: REQUEST_LIMIT
          })
        ).requests
    })
      .then((nextRequests) => {
        if (!cancelled) {
          setRequests(nextRequests)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(toErrorMessage(cause))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [environmentId, refreshNonce, localRefreshNonce, window])

  useEffect(() => {
    if (!liveRefresh || liveTick === 0) {
      return
    }
    const controller = new AbortController()
    const requestTarget = buildTarget(environmentId)
    void callRuntimeRpc<MagpieRequestsResponse>(
      requestTarget,
      'magpie.requests',
      { window, limit: REQUEST_LIMIT },
      { signal: controller.signal, background: true }
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setMagpieCachedValue(requestTarget, `requests:${window}`, res.requests)
          setRequests(res.requests)
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [environmentId, liveRefresh, liveTick, window])

  const refreshRequests = useCallback(() => {
    setLocalRefreshNonce((value) => value + 1)
  }, [])

  return {
    window,
    setWindow,
    requests,
    requestsLoading: loading,
    requestsError: error,
    refreshRequests
  }
}
