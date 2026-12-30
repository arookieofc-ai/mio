import {
  managedDataAccountProviders,
  visibleDataAccounts
} from '../../../../shared/agent-accounts/managed-account-types'
import type { ClaudeAccountService } from '../../../claude-accounts/service'
import { hasAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { getManagedDataAccountService } from '../../../managed-data-accounts/service'
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState,
  ManagedDataRoster
} from '../../../../shared/agent-accounts/managed-account-types'
import type { CodexAccountService } from '../../../codex-accounts/service'
import type { CodexResetCreditRejectedBeforeProviderReason } from '../../../codex-accounts/account-management/codex-account-service-types'
import type { RateLimitService } from '../../../rate-limits/service/rate-limit-service'
import type {
  CodexRateLimitResetOutcome,
  RateLimitState
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { CodexResetCreditExpectedScope } from '../../../../shared/agent-accounts/codex/codex-reset-credit-scope'

export type RuntimeAccountServices = {
  claudeAccounts: ClaudeAccountService
  codexAccounts: CodexAccountService
  rateLimits: RateLimitService
}

export type AccountsSnapshot = ManagedDataRoster & {
  claude: ClaudeRateLimitAccountsState
  codex: CodexRateLimitAccountsState
  rateLimits: RateLimitState
}

export type CodexRateLimitResetRpcResult = {
  scope: CodexResetCreditExpectedScope
  snapshot: AccountsSnapshot
} & (
  | { outcome: CodexRateLimitResetOutcome }
  | {
      status: 'rejectedBeforeProvider'
      retryDisposition: 'discardAttempt'
      reason: CodexResetCreditRejectedBeforeProviderReason
    }
)

export function readStreamDataAccountsSnapshot(): ManagedDataRoster {
  const snapshot: ManagedDataRoster = {}
  if (hasAppEnvironment()) {
    const service = getManagedDataAccountService()
    for (const provider of managedDataAccountProviders) {
      try {
        snapshot[provider] = service.list(provider)
      } catch {
        // Optional unavailable evidence must not swallow another provider's committed change.
      }
    }
  }
  return visibleDataAccounts(snapshot)
}

export function readDataAccountsSnapshot(): ManagedDataRoster {
  if (!hasAppEnvironment()) {
    return {}
  }
  const service = getManagedDataAccountService()
  return visibleDataAccounts(
    Object.fromEntries(
      managedDataAccountProviders.map((provider) => [provider, service.list(provider)])
    )
  )
}
