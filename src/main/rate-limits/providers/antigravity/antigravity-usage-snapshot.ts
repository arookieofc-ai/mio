import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { emptyUsageResult } from '../empty-usage-result'
// A null slot means loading to readers; a disabled meter must settle instead.
export function antigravityUsageDisabledSnapshot(now: number = Date.now()): ProviderRateLimits {
  return emptyUsageResult('antigravity', now, 'idle', null)
}
