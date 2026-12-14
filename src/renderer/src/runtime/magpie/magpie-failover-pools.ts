import type { MagpieSubscriptionAccount } from '../../../../shared/magpie/magpie-types'
import {
  getMagpieWindowUsedPercent,
  magpieAgentMatchesProvider,
  parseMagpieAccountDisplay
} from '@/components/status-bar/accounts/magpie-account-menu-format'
import { parseMagpieResetAtMs } from '@/components/status-bar/accounts/magpie-account-usage-sync'

export function magpieAccountIdentityKey(
  account: Pick<MagpieSubscriptionAccount, 'agent' | 'user'>
): string {
  const target = parseMagpieAccountDisplay({ user: account.user, plan: null }).target.toLowerCase()
  return `${account.agent.trim().toLowerCase()}:${target}`
}

export function windowPoolKey(name: string): string {
  const parts = name.split('·').map((part) => part.trim().toLowerCase())
  if (parts.length <= 1) {
    return 'default'
  }
  return parts
    .slice(0, -1)
    .join('·')
    .replace(/\s*&\s*/g, '/')
    .replace(/\s+/g, ' ')
}

function windowEffectiveRemaining(
  window: MagpieSubscriptionAccount['windows'][number],
  now: number
): number | null {
  const used = getMagpieWindowUsedPercent(window)
  if (used === null) {
    return null
  }
  const resetMs = parseMagpieResetAtMs(window.resetsAt)
  if (resetMs !== null && resetMs <= now) {
    return 100
  }
  return Math.max(0, Math.min(100, 100 - used))
}

export function accountPoolMinRemaining(
  account: MagpieSubscriptionAccount,
  now: number
): Map<string, number> {
  const byPool = new Map<string, number>()
  for (const window of account.windows) {
    const remaining = windowEffectiveRemaining(window, now)
    if (remaining === null) {
      continue
    }
    const pool = windowPoolKey(window.name)
    const prev = byPool.get(pool)
    byPool.set(pool, prev === undefined ? remaining : Math.min(prev, remaining))
  }
  return byPool
}

/**
 * Returns the list of exhausted pool keys (empty when the account still has headroom in all pools).
 * Stale 0% windows whose `resetsAt` has already passed are not considered exhausted.
 */
export function getExhaustedMagpiePools(
  account: MagpieSubscriptionAccount,
  now = Date.now()
): string[] {
  const byPool = accountPoolMinRemaining(account, now)
  const exhausted: string[] = []
  for (const [pool, minRemaining] of byPool.entries()) {
    if (minRemaining <= 0) {
      exhausted.push(pool)
    }
  }
  return exhausted
}

export function isMagpieAccountQuotaExhausted(
  account: MagpieSubscriptionAccount,
  now = Date.now()
): boolean {
  return getExhaustedMagpiePools(account, now).length > 0
}

export function accountHeadroomScore(
  account: MagpieSubscriptionAccount,
  now: number
): { measured: boolean; minRemaining: number; avgRemaining: number } {
  const values: number[] = []
  for (const window of account.windows) {
    const remaining = windowEffectiveRemaining(window, now)
    if (remaining !== null) {
      values.push(remaining)
    }
  }
  if (values.length === 0) {
    return { measured: false, minRemaining: 0, avgRemaining: 0 }
  }
  return {
    measured: true,
    minRemaining: Math.min(...values),
    avgRemaining: values.reduce((sum, value) => sum + value, 0) / values.length
  }
}

export function selectMagpieFailoverCandidate(args: {
  accounts: readonly MagpieSubscriptionAccount[]
  agent: string
  now?: number
  /** Force switching away from the active account (e.g. a live chat turn hit a usage-limit cut). */
  forceActiveExhausted?: boolean
  excludedAccountKeys?: ReadonlySet<string>
}): { active: MagpieSubscriptionAccount; candidate: MagpieSubscriptionAccount } | null {
  const now = args.now ?? Date.now()
  const matching = args.accounts.filter((account) =>
    magpieAgentMatchesProvider(account.agent, args.agent)
  )
  if (matching.length < 2) {
    return null
  }
  const active = matching.find((account) => account.active)
  if (!active) {
    return null
  }
  const exhaustedPools = getExhaustedMagpiePools(active, now)
  if (!args.forceActiveExhausted && exhaustedPools.length === 0) {
    return null
  }
  const activeKey = magpieAccountIdentityKey(active)
  const activePools = accountPoolMinRemaining(active, now)

  const candidates = matching.filter((account) => {
    if (account.active || !account.on) {
      return false
    }
    const key = magpieAccountIdentityKey(account)
    if (key === activeKey || args.excludedAccountKeys?.has(key)) {
      return false
    }
    const candidatePools = accountPoolMinRemaining(account, now)
    // Candidate with known readings must not be exhausted on all pools (or on the exhausted pool).
    if (candidatePools.size > 0) {
      if (exhaustedPools.length > 0) {
        const improvesExhaustedPool = exhaustedPools.some(
          (pool) => (candidatePools.get(pool) ?? 100) > 0
        )
        if (!improvesExhaustedPool) {
          return false
        }
        // For proactive multi-pool failover (e.g. Antigravity), avoid trading one healthy pool for 0%.
        if (!args.forceActiveExhausted && activePools.size > 1) {
          for (const [pool, remaining] of activePools.entries()) {
            if (remaining > 0 && (candidatePools.get(pool) ?? 100) <= 0) {
              return false
            }
          }
        }
      } else {
        const allExhausted = [...candidatePools.values()].every((remaining) => remaining <= 0)
        if (allExhausted) {
          return false
        }
      }
    }
    return true
  })

  if (candidates.length === 0) {
    return null
  }

  candidates.sort((a, b) => {
    const scoreA = accountHeadroomScore(a, now)
    const scoreB = accountHeadroomScore(b, now)
    if (scoreA.measured !== scoreB.measured) {
      return scoreA.measured ? -1 : 1
    }
    if (scoreB.minRemaining !== scoreA.minRemaining) {
      return scoreB.minRemaining - scoreA.minRemaining
    }
    return scoreB.avgRemaining - scoreA.avgRemaining
  })

  return { active, candidate: candidates[0]! }
}
