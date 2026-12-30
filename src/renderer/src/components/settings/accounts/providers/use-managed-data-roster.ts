import { useCallback, useEffect, useRef, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  managedDataAccountProviders,
  visibleDataAccounts,
  type ManagedDataAccountProvider,
  type ManagedDataAccountsState
} from '../../../../../../shared/agent-accounts/managed-account-types'
import type { DataRoster } from '../account-services'

export function useManagedDataRoster(
  owner: RuntimeClientTarget,
  runtime: LocalAccountRuntime,
  revision: number,
  snapshot?: DataRoster
) {
  const [loaded, setLoaded] = useState<{
    data: DataRoster
    snapshot?: DataRoster
    failed: boolean
  }>({ data: {}, failed: false })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const environmentId = owner.kind === 'environment' ? owner.environmentId : null
  const distro = runtime.runtime === 'wsl' ? (runtime.wslDistro ?? null) : undefined
  const stream = distro === undefined ? snapshot : undefined
  const current =
    stream && loaded.snapshot !== stream
      ? { data: stream, failed: !stream.opencode || !stream.devin }
      : loaded
  const request = useRef<AbortController | null>(null)

  const reload = useCallback(
    async (background = false) => {
      request.current?.abort()
      const controller = new AbortController()
      request.current = controller
      const { signal } = controller
      setLoading(true)
      const target: RuntimeClientTarget = environmentId
        ? { kind: 'environment', environmentId }
        : { kind: 'local' }
      try {
        if (distro === undefined) {
          const next = await callRuntimeRpc<DataRoster>(target, 'accounts.listData', undefined, {
            signal
          })
          if (!signal.aborted) {
            setLoaded({ data: next, snapshot: stream, failed: !next.opencode || !next.devin })
          }
        } else {
          const list = (provider: ManagedDataAccountProvider) =>
            callRuntimeRpc<ManagedDataAccountsState>(
              target,
              'accounts.wslData',
              {
                target: { runtime: 'wsl', wslDistro: requireWslAccountDistro(distro) },
                request: { action: 'list', provider, background }
              },
              { signal, timeoutMs: 60000 }
            )
          const results = await Promise.allSettled(managedDataAccountProviders.map(list))
          if (!signal.aborted) {
            const data: DataRoster = {}
            for (const [index, result] of results.entries()) {
              if (result.status === 'fulfilled') {
                data[managedDataAccountProviders[index]] = result.value
              }
            }
            setLoaded({ data, failed: results.some((result) => result.status === 'rejected') })
          }
        }
      } catch {
        if (!signal.aborted) {
          setLoaded((previous) => ({
            data: stream ?? previous.data,
            snapshot: stream,
            failed: true
          }))
        }
      }
      if (!signal.aborted) {
        setLoading(false)
      }
    },
    [distro, environmentId, stream]
  )

  useEffect(() => {
    if (!stream) {
      void reload(true)
    } else {
      setLoading(false)
    }
    return () => request.current?.abort()
  }, [reload, revision, stream])

  function update(provider: ManagedDataAccountProvider, state: ManagedDataAccountsState): void {
    request.current?.abort()
    setLoading(false)
    setLoaded({
      data: { ...current.data, [provider]: state },
      snapshot: stream,
      failed: current.failed
    })
  }

  return {
    data: visibleDataAccounts(current.data),
    loading,
    failed: current.failed,
    reload,
    update,
    busy,
    setBusy
  }
}
