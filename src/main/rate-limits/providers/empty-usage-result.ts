import type {
  ProviderRateLimits,
  UsageRateLimitMetadata
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export function emptyUsageResult(
  provider: ProviderRateLimits['provider'],
  updatedAt: number,
  status: ProviderRateLimits['status'],
  error: string | null,
  usageMetadata?: UsageRateLimitMetadata
): ProviderRateLimits {
  return {
    provider,
    session: null,
    weekly: null,
    ...(provider === 'opencode-go' || provider === 'zcode' ? { monthly: null } : {}),
    updatedAt,
    error,
    status,
    ...(usageMetadata ? { usageMetadata } : {})
  }
}
