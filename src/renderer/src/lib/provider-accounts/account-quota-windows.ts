import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { validResetAt } from '../../../../shared/agent-usage/rate-limits/rate-limit-reset-format'
import { getBlockedUsageWindows } from '../../../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import { formatPlanLabel } from '@/components/status-bar/usage/usage-roster-formatting'

export function quotaExpired(window: RateLimitWindow, now: number): boolean {
  const reset = validResetAt(window.resetsAt)
  return reset !== null && reset <= now
}

export type AccountQuotaAverage = {
  id: string
  plan: string
  minutes: number
  count: number
  remaining: number
  nextReset: number | null
}

/** One provider and runtime per group. Only readings verified against saved accounts participate. */
export function accountQuotaAverages(
  readings: readonly ProviderRateLimits[],
  now: number
): AccountQuotaAverage[] {
  const totals = new Map<string, AccountQuotaAverage>()
  const seen = new Set<string>()
  for (const limits of readings) {
    const plan = formatPlanLabel(limits.planType, limits.provider)
    const account = limits.usageMetadata?.readingAccount
    if (
      !plan ||
      !account ||
      account.apiAccount ||
      !account.accountId ||
      limits.usageMetadata?.unverifiableOwner ||
      limits.usageMetadata?.ownerNotSetUp ||
      (limits.status !== 'ok' && !(limits.status === 'fetching' && !limits.error)) ||
      !(limits.updatedAt > 0) ||
      validResetAt(limits.updatedAt) === null
    ) {
      continue
    }
    const runtime = account.runtime === 'host' ? 'host' : account.wslDistro?.trim().toLowerCase()
    if (!runtime) {
      continue
    }
    const scope = [limits.provider, account.runtime, runtime]
    const owner = JSON.stringify([...scope, account.accountId])
    if (seen.has(owner)) {
      continue
    }
    seen.add(owner)
    const blocked = getBlockedUsageWindows(limits)
    for (const key of ['session', 'weekly', 'monthly'] as const) {
      const window = limits[key]
      if (
        !window ||
        !Number.isFinite(window.usedPercent) ||
        !Number.isFinite(window.windowMinutes) ||
        !(window.windowMinutes > 0) ||
        (window.resetsAt != null && validResetAt(window.resetsAt) === null) ||
        quotaExpired(window, now)
      ) {
        continue
      }
      const minutes = window.windowMinutes
      const id = JSON.stringify([...scope, limits.planType?.trim().toLowerCase(), key, minutes])
      const total = totals.get(id) ?? { id, plan, minutes, count: 0, remaining: 0, nextReset: null }
      const blocker = blocked.get(window)
      const held = blocker && !quotaExpired(blocker, now)
      const reset = validResetAt(held ? blocker.resetsAt : window.resetsAt)
      total.count++
      total.remaining += held ? 0 : Math.min(100, Math.max(0, 100 - window.usedPercent))
      if (reset !== null && (total.nextReset === null || reset < total.nextReset)) {
        total.nextReset = reset
      }
      totals.set(id, total)
    }
  }
  return [...totals.values()]
    .filter(({ count }) => count >= 2)
    .map((total) => ({ ...total, remaining: Math.round(total.remaining / total.count) }))
}
