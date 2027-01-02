import type {
  ProviderRateLimits,
  UsageRateLimitMetadata
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { emptyUsageResult } from '../empty-usage-result'

export function claudeLoginRefused(reading: ProviderRateLimits): boolean {
  return ['missing-credentials', 'missing-scope', 'no-subscription'].includes(
    reading.usageMetadata?.failureKind ?? ''
  )
}

export function abortedClaudeRateLimitResult(): ProviderRateLimits {
  return emptyUsageResult('claude', Date.now(), 'error', 'Rate-limit fetch aborted')
}

export function makeClaudeUsageResult(
  status: ProviderRateLimits['status'],
  error: string | null,
  metadata: UsageRateLimitMetadata
): ProviderRateLimits {
  return { ...emptyUsageResult('claude', Date.now(), status, error), usageMetadata: metadata }
}

// Not idle: the meter draws idle as pending, and nothing here will settle it.
export function claudeOAuthUsageDisabledResult(): ProviderRateLimits {
  return makeClaudeUsageResult('unavailable', 'Usage appears when a Claude session runs.', {
    failureKind: 'usage-unavailable',
    attemptedSources: []
  })
}

// Account rows explain host/profile failures; usage keeps its generic message.
export function claudeUsageUnavailable(): ProviderRateLimits {
  return makeClaudeUsageResult('error', 'Claude usage is unavailable right now.', {
    failureKind: 'usage-unavailable',
    attemptedSources: []
  })
}
