import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { emptyUsageResult } from '../empty-usage-result'

export function abortedCodexRateLimitResult(): ProviderRateLimits {
  return emptyUsageResult('codex', Date.now(), 'error', 'Rate-limit fetch aborted')
}
