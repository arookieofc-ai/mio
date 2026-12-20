import type { CodexResetCreditExpectedScope } from '../../../../shared/agent-accounts/codex/codex-reset-credit-scope'
import {
  readStreamDataAccountsSnapshot,
  type CodexRateLimitResetRpcResult,
  type RuntimeAccountServices
} from './runtime-account-snapshots'

export async function consumeRuntimeCodexResetCredit(
  services: RuntimeAccountServices,
  idempotencyKey: string,
  expectedScope: CodexResetCreditExpectedScope
): Promise<CodexRateLimitResetRpcResult> {
  const { claudeAccounts, codexAccounts } = services
  const result = await codexAccounts.consumeRateLimitResetCredit(idempotencyKey, expectedScope)
  // A phone replaces its whole snapshot with this one, so it keeps the OpenCode and Devin profiles.
  const snapshot = {
    ...readStreamDataAccountsSnapshot(),
    claude: claudeAccounts.listAccounts(),
    codex: result.codex,
    rateLimits: result.rateLimits
  }
  if ('status' in result) {
    return {
      status: result.status,
      retryDisposition: result.retryDisposition,
      reason: result.reason,
      scope: result.scope,
      snapshot
    }
  }
  return { outcome: result.outcome, scope: result.scope, snapshot }
}
