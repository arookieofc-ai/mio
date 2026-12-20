import type { CodexAccountSelectionTarget } from '../../../shared/agent-accounts/codex/codex-selection-lane'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'

export function startCodexAccountQuotaRefresh(
  rateLimits: RateLimitService,
  outgoingAccountId: string | null | undefined,
  target: CodexAccountSelectionTarget | undefined
): void {
  void rateLimits.refreshForCodexAccountChange(outgoingAccountId, target).catch((error) => {
    console.error('[codex-accounts] Quota refresh after account change failed:', error)
  })
}
