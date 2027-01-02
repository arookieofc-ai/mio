import type { ProviderRateLimits } from '../agent-usage/rate-limits/rate-limit-types'
import { rateLimitSpentUntil } from '../agent-usage/rate-limits/rate-limit-spent-windows'

export type AutomaticAccountCandidateStatus =
  | 'ready'
  | 'plan-inactive'
  | 'usage-failing'
  | 'auth-failed'
  | 'disabled'

export type AutomaticAccountCandidate = {
  accountId: string
  apiAccount?: true
  status: AutomaticAccountCandidateStatus
  rateLimits: ProviderRateLimits | null
  updatedAt: number
  currentlySelected?: boolean
  stableOrder?: number
}

export type AutomaticAccountCandidateDecision = {
  accountId: string
  eligible: boolean
  reason: string
  usageKnown: boolean
  remainingPercent: number | null
  nextResetAt: number | null
}

export type AutomaticAccountSelectionReason =
  | 'highest-remaining'
  | 'earliest-reset'
  | 'fallback-unknown-usage'
  | 'no-available-account'

export type AutomaticAccountSelection = {
  accountId: string | null
  reason: AutomaticAccountSelectionReason
  candidates: AutomaticAccountCandidateDecision[]
}

const USAGE_FRESHNESS_MS = 30 * 60 * 1000

function windows(rateLimits: ProviderRateLimits | null) {
  return [
    rateLimits?.session,
    rateLimits?.weekly,
    rateLimits?.fableWeekly,
    rateLimits?.monthly
  ].filter(
    (window): window is NonNullable<typeof window> => window !== null && window !== undefined
  )
}

function usageKnown(candidate: AutomaticAccountCandidate, now: number): boolean {
  const rateLimits = candidate.rateLimits
  if (
    !rateLimits ||
    rateLimits.usageMetadata?.hydrated ||
    rateLimits.status !== 'ok' ||
    rateLimits.updatedAt <= 0
  ) {
    return false
  }
  return now - rateLimits.updatedAt <= USAGE_FRESHNESS_MS
}

function usageMetrics(candidate: AutomaticAccountCandidate, now: number) {
  const accountWindows = windows(candidate.rateLimits)
  const remainingPercent = accountWindows.length
    ? Math.min(...accountWindows.map((window) => Math.max(0, 100 - window.usedPercent)))
    : null
  const nextResetAt = accountWindows.reduce<number | null>((earliest, window) => {
    if (!window.resetsAt || window.resetsAt <= now) {
      return earliest
    }
    return earliest === null ? window.resetsAt : Math.min(earliest, window.resetsAt)
  }, null)
  const exhausted = accountWindows.some(
    (window) => window.usedPercent >= 100 && (!window.resetsAt || window.resetsAt > now)
  )
  return { remainingPercent, nextResetAt, exhausted }
}

function decision(
  candidate: AutomaticAccountCandidate,
  now: number
): AutomaticAccountCandidateDecision {
  const known = usageKnown(candidate, now)
  const metrics = usageMetrics(candidate, now)
  if (candidate.apiAccount) {
    return {
      accountId: candidate.accountId,
      eligible: false,
      reason: 'api-account',
      usageKnown: false,
      remainingPercent: null,
      nextResetAt: null
    }
  }
  if (candidate.status !== 'ready') {
    return {
      accountId: candidate.accountId,
      eligible: false,
      reason: candidate.status,
      usageKnown: known,
      remainingPercent: metrics.remainingPercent,
      nextResetAt: metrics.nextResetAt
    }
  }
  const retainedUntil =
    candidate.rateLimits?.provider === 'claude' &&
    candidate.rateLimits.usageMetadata?.readingAccount?.accountId === candidate.accountId
      ? rateLimitSpentUntil(candidate.rateLimits)
      : undefined
  if ((known && metrics.exhausted) || (retainedUntil != null && retainedUntil > now)) {
    return {
      accountId: candidate.accountId,
      eligible: false,
      reason: 'quota-exhausted',
      usageKnown: true,
      remainingPercent: metrics.remainingPercent,
      nextResetAt: metrics.nextResetAt
    }
  }
  return {
    accountId: candidate.accountId,
    eligible: true,
    reason: known ? 'ready' : 'usage-unknown',
    usageKnown: known,
    remainingPercent: metrics.remainingPercent,
    nextResetAt: metrics.nextResetAt
  }
}

export function selectAutomaticAccount(
  candidates: readonly AutomaticAccountCandidate[],
  now = Date.now()
): AutomaticAccountSelection {
  const decisions = candidates.map((candidate) => decision(candidate, now))
  const eligible = candidates
    .map((candidate, index) => ({ candidate, decision: decisions[index] }))
    .filter(({ decision }) => decision.eligible)

  if (!eligible.length) {
    return { accountId: null, reason: 'no-available-account', candidates: decisions }
  }

  const hasKnownUsage = eligible.some(({ decision }) => decision.usageKnown)
  const ranked = [...eligible].sort((left, right) => {
    if (left.decision.usageKnown !== right.decision.usageKnown) {
      return left.decision.usageKnown ? -1 : 1
    }
    if (hasKnownUsage && left.decision.remainingPercent !== right.decision.remainingPercent) {
      return (right.decision.remainingPercent ?? -1) - (left.decision.remainingPercent ?? -1)
    }
    if (left.decision.nextResetAt !== right.decision.nextResetAt) {
      if (left.decision.nextResetAt === null) {
        return 1
      }
      if (right.decision.nextResetAt === null) {
        return -1
      }
      return left.decision.nextResetAt - right.decision.nextResetAt
    }
    if (left.candidate.currentlySelected !== right.candidate.currentlySelected) {
      return left.candidate.currentlySelected ? -1 : 1
    }
    return (
      (left.candidate.stableOrder ?? Number.MAX_SAFE_INTEGER) -
        (right.candidate.stableOrder ?? Number.MAX_SAFE_INTEGER) ||
      left.candidate.accountId.localeCompare(right.candidate.accountId)
    )
  })

  const selected = ranked[0]
  return {
    accountId: selected.candidate.accountId,
    reason: hasKnownUsage
      ? ranked.some(
          ({ decision }) => decision.remainingPercent !== selected.decision.remainingPercent
        )
        ? 'highest-remaining'
        : 'earliest-reset'
      : 'fallback-unknown-usage',
    candidates: decisions
  }
}
