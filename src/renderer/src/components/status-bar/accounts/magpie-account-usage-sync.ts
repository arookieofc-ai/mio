import type {
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitState,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  MagpieAccountQuotaWindow,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import { magpieAgentMatchesProvider, parseMagpieAccountDisplay } from './magpie-account-menu-format'

const FIVE_HOUR_MINUTES = 300
const WEEKLY_MINUTES = 10_080

export function parseMagpieResetAtMs(resetsAt: string | null | undefined): number | null {
  if (!resetsAt) {
    return null
  }
  const ms = Date.parse(resetsAt)
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

function parseIsoTimestampMs(value: string | null | undefined): number | null {
  if (!value) {
    return null
  }
  const ms = Date.parse(value)
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

export function collectMagpieResetTimestamps(
  accounts: readonly MagpieSubscriptionAccount[]
): (number | null)[] {
  const timestamps: number[] = []
  for (const account of accounts) {
    for (const window of account.windows) {
      const ms = parseMagpieResetAtMs(window.resetsAt)
      if (ms !== null) {
        timestamps.push(ms)
      }
    }
  }
  return timestamps
}

function normalizeEmail(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase()
  return trimmed && trimmed.length > 0 ? trimmed : null
}

function rateLimitWindowToMagpieWindow(
  name: string,
  window: RateLimitWindow
): MagpieAccountQuotaWindow {
  const used = Math.max(0, Math.min(100, window.usedPercent))
  return {
    name,
    used,
    remaining: Math.max(0, Math.min(100, 100 - used)),
    resetsAt:
      window.resetsAt !== null && Number.isFinite(window.resetsAt)
        ? new Date(window.resetsAt).toISOString()
        : null,
    display: null,
    unit: '%'
  }
}

function formatBucketDurationLabel(bucket: RateLimitBucket): string | null {
  if (bucket.windowMinutes === FIVE_HOUR_MINUTES) {
    return '5 hours'
  }
  if (bucket.windowMinutes === WEEKLY_MINUTES) {
    return '7 days'
  }
  if (bucket.windowMinutes > 0 && bucket.windowMinutes % 1440 === 0) {
    const days = bucket.windowMinutes / 1440
    return days === 1 ? '1 day' : `${days} days`
  }
  if (bucket.windowMinutes > 0 && bucket.windowMinutes % 60 === 0) {
    const hours = bucket.windowMinutes / 60
    return hours === 1 ? '1 hour' : `${hours} hours`
  }
  return bucket.windowName?.trim() || null
}

function bucketToMagpieWindow(bucket: RateLimitBucket): MagpieAccountQuotaWindow {
  const duration = formatBucketDurationLabel(bucket)
  const name = bucket.group
    ? duration
      ? `${bucket.group} · ${duration}`
      : bucket.group
    : bucket.name
  return rateLimitWindowToMagpieWindow(name, bucket)
}

function buildWindowsFromProvider(provider: ProviderRateLimits): MagpieAccountQuotaWindow[] {
  if (provider.buckets && provider.buckets.length > 0) {
    return provider.buckets.map(bucketToMagpieWindow)
  }
  const windows: MagpieAccountQuotaWindow[] = []
  if (provider.session) {
    const label =
      provider.session.windowMinutes === FIVE_HOUR_MINUTES
        ? '5 hours'
        : provider.session.windowMinutes > 0 && provider.session.windowMinutes % 60 === 0
          ? `${provider.session.windowMinutes / 60} hours`
          : '5 hours'
    windows.push(rateLimitWindowToMagpieWindow(label, provider.session))
  }
  if (provider.weekly) {
    windows.push(rateLimitWindowToMagpieWindow('7 days', provider.weekly))
  }
  if (provider.fableWeekly) {
    windows.push(rateLimitWindowToMagpieWindow('Fable', provider.fableWeekly))
  }
  if (provider.monthly) {
    windows.push(rateLimitWindowToMagpieWindow('30 days', provider.monthly))
  }
  return windows
}

export function magpieWindowCategoryKey(name: string): string {
  const lower = name.trim().toLowerCase()
  const parts = lower.split('·').map((part) => part.trim())
  const durationPart = parts.length > 1 ? parts.at(-1)! : lower
  const groupPart =
    parts.length > 1
      ? parts
          .slice(0, -1)
          .join('·')
          .replace(/\s*&\s*/g, '/')
          .replace(/\s+/g, ' ')
      : ''
  let normalizedDuration = durationPart
  if (/^(5\s*h|5\s*hours?|session)$/.test(durationPart)) {
    normalizedDuration = '5h'
  } else if (/^(7\s*d|7\s*days?|weekly|wk)$/.test(durationPart)) {
    normalizedDuration = '7d'
  } else if (/^(30\s*d|30\s*days?|monthly)$/.test(durationPart)) {
    normalizedDuration = '30d'
  }
  return groupPart ? `${groupPart}::${normalizedDuration}` : normalizedDuration
}

function hasLiveProviderWindows(
  provider: ProviderRateLimits | null | undefined
): provider is ProviderRateLimits {
  if (!provider || provider.status === 'unavailable' || provider.status === 'idle') {
    return false
  }
  return Boolean(
    provider.session ||
    provider.weekly ||
    provider.fableWeekly ||
    provider.monthly ||
    (provider.buckets && provider.buckets.length > 0)
  )
}

function mergeProviderWindowsIntoAccount(
  existing: readonly MagpieAccountQuotaWindow[],
  liveWindows: readonly MagpieAccountQuotaWindow[]
): MagpieAccountQuotaWindow[] {
  const liveKeys = new Set(liveWindows.map((window) => magpieWindowCategoryKey(window.name)))
  const preservedExtras = existing.filter(
    (window) => !liveKeys.has(magpieWindowCategoryKey(window.name))
  )
  return [...liveWindows, ...preservedExtras]
}

/**
 * Overlays live Mio `ProviderRateLimits` onto the matching active Magpie account so the account
 * list stays consistent with the top provider card (and avoids stale cached Magpie readings).
 */
export function reconcileMagpieAccountsWithProvider(
  accounts: readonly MagpieSubscriptionAccount[],
  provider: ProviderRateLimits | null | undefined
): MagpieSubscriptionAccount[] {
  if (!hasLiveProviderWindows(provider) || accounts.length === 0) {
    return [...accounts]
  }
  const liveWindows = buildWindowsFromProvider(provider)
  if (liveWindows.length === 0) {
    return [...accounts]
  }
  const providerEmail = normalizeEmail(provider.usageMetadata?.account?.email)
  let targetIndex = -1
  if (providerEmail) {
    targetIndex = accounts.findIndex(
      (account) =>
        magpieAgentMatchesProvider(account.agent, provider.provider) &&
        normalizeEmail(parseMagpieAccountDisplay(account).target) === providerEmail
    )
    // Provider metadata names another account than the active Magpie one; never cross-apply.
    if (targetIndex === -1) {
      return [...accounts]
    }
  } else {
    targetIndex = accounts.findIndex(
      (account) => account.active && magpieAgentMatchesProvider(account.agent, provider.provider)
    )
  }
  if (targetIndex === -1) {
    return [...accounts]
  }
  const target = accounts[targetIndex]!
  const accountReadAtMs = parseIsoTimestampMs(target.readAt)
  const providerUpdatedAt = provider.updatedAt
  const magpieIsStrictlyNewer =
    accountReadAtMs !== null &&
    providerUpdatedAt > 0 &&
    accountReadAtMs > providerUpdatedAt + 10_000 &&
    target.windows.length > 0 &&
    target.windows.some((window) => parseMagpieResetAtMs(window.resetsAt) !== null)
  if (magpieIsStrictlyNewer) {
    return [...accounts]
  }
  const reconciled: MagpieSubscriptionAccount = {
    ...target,
    windows: mergeProviderWindowsIntoAccount(target.windows, liveWindows),
    readAt: providerUpdatedAt > 0 ? new Date(providerUpdatedAt).toISOString() : target.readAt
  }
  const next = [...accounts]
  next[targetIndex] = reconciled
  return next
}

export function extractRateLimitStateProviders(
  state: RateLimitState
): (ProviderRateLimits | null)[] {
  return [
    state.claude,
    state.codex,
    state.opencodeGo,
    state.kimi,
    state.minimax,
    state.grok,
    state.antigravity,
    state.cursor,
    state.zcode,
    state.muse
  ]
}

export function reconcileMagpieAccountsWithProviders(
  accounts: readonly MagpieSubscriptionAccount[],
  providers: readonly (ProviderRateLimits | null | undefined)[]
): MagpieSubscriptionAccount[] {
  let current = [...accounts]
  for (const provider of providers) {
    if (provider) {
      current = reconcileMagpieAccountsWithProvider(current, provider)
    }
  }
  return current
}

/** Splices a fast per-agent refresh back into the cached all-accounts list without dropping other agents. */
export function mergeMagpieAgentAccounts(
  existingAll: readonly MagpieSubscriptionAccount[] | null,
  agent: string,
  refreshedAgentAccounts: readonly MagpieSubscriptionAccount[]
): MagpieSubscriptionAccount[] {
  if (!existingAll || existingAll.length === 0) {
    return [...refreshedAgentAccounts]
  }
  const firstIndex = existingAll.findIndex((account) =>
    magpieAgentMatchesProvider(account.agent, agent)
  )
  const others = existingAll.filter((account) => !magpieAgentMatchesProvider(account.agent, agent))
  if (firstIndex === -1) {
    return [...others, ...refreshedAgentAccounts]
  }
  return [...others.slice(0, firstIndex), ...refreshedAgentAccounts, ...others.slice(firstIndex)]
}
