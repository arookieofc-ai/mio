import { useEffect, useRef, useState } from 'react'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { MagpieSubscriptionAccount } from '../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getMagpieCachedValue, subscribeMagpieCache } from './magpie-query-cache'
import {
  selectMagpieFailoverCandidate,
  tryMagpieAutoFailover,
  useMagpieAutoFailoverEnabled
} from './magpie-auto-failover'
import { reconcileMagpieAccountsWithProviders } from '@/components/status-bar/accounts/magpie-account-usage-sync'

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
}

/**
 * Watches live usage readings and cached Magpie accounts so an exhausted active account
 * seamlessly fails over to the healthiest available sibling account when auto-switch is enabled.
 */
export function useMagpieProactiveAutoFailover({
  target,
  enabled,
  providers,
  onSwitched
}: {
  target: RuntimeClientTarget | null
  enabled: boolean
  providers: readonly ProviderRateLimits[]
  onSwitched: () => void
}): void {
  const [autoFailoverEnabled] = useMagpieAutoFailoverEnabled()
  const [cacheVersion, setCacheVersion] = useState(0)
  const onSwitchedRef = useRef(onSwitched)
  useEffect(() => {
    onSwitchedRef.current = onSwitched
  }, [onSwitched])

  const targetKind = target?.kind ?? null
  const environmentId = target?.kind === 'environment' ? target.environmentId : null

  useEffect(() => {
    if (!enabled || !autoFailoverEnabled || !targetKind) {
      return
    }
    const rpcTarget = buildTarget(environmentId)
    return subscribeMagpieCache(rpcTarget, 'accounts', () => {
      setCacheVersion((version) => version + 1)
    })
  }, [autoFailoverEnabled, enabled, environmentId, targetKind])

  useEffect(() => {
    if (!enabled || !autoFailoverEnabled || !targetKind) {
      return
    }
    const rpcTarget = buildTarget(environmentId)
    const cachedAccounts = getMagpieCachedValue<MagpieSubscriptionAccount[]>(rpcTarget, 'accounts')
    if (!cachedAccounts || cachedAccounts.length < 2) {
      return
    }
    const reconciled = reconcileMagpieAccountsWithProviders(cachedAccounts, providers)
    const agentCounts = new Map<string, { canonical: string; count: number; hasActive: boolean }>()
    for (const account of reconciled) {
      const key = account.agent.trim().toLowerCase()
      const existing = agentCounts.get(key)
      if (existing) {
        existing.count += 1
        existing.hasActive = existing.hasActive || account.active
      } else {
        agentCounts.set(key, {
          canonical: account.agent,
          count: 1,
          hasActive: account.active
        })
      }
    }

    let cancelled = false
    for (const entry of agentCounts.values()) {
      if (entry.count < 2 || !entry.hasActive) {
        continue
      }
      const candidate = selectMagpieFailoverCandidate({
        accounts: reconciled,
        agent: entry.canonical
      })
      if (!candidate) {
        continue
      }
      void tryMagpieAutoFailover({
        target: rpcTarget,
        agent: entry.canonical,
        accounts: reconciled,
        onSwitched: () => {
          if (!cancelled) {
            onSwitchedRef.current()
          }
        }
      })
    }

    return () => {
      cancelled = true
    }
  }, [autoFailoverEnabled, cacheVersion, enabled, environmentId, providers, targetKind])
}
