import type {
  CodexManagedAccount,
  CodexManagedAccountSummary,
  CodexRateLimitAccountsState
} from '../../../shared/agent-accounts/managed-account-types'
import type { CodexResetCreditExpectedScope } from '../../../shared/agent-accounts/codex/codex-reset-credit-scope'
import type { RateLimitState } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { Store } from '../../persistence/loading-store/store'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import type {
  CodexResetCreditConsumeResult,
  CodexResetCreditConsumedResult
} from '../account-management/codex-account-service-types'
import type { CodexManagedHomePath } from '../managed-homes/codex-managed-home-path'
import {
  CodexResetCreditLedger,
  resetAccountScopeKey,
  resetScopeKey,
  type CodexResetCreditAttempt
} from './codex-reset-credit-ledger'
import {
  CodexResetCreditScopeRejection,
  validateCodexResetCreditScope,
  type CodexResetCreditScopeValidation
} from './codex-reset-credit-scope-validation'

type CodexResetCreditCoordinatorDependencies = {
  store: Store
  rateLimits: RateLimitService
  managedHomePaths: CodexManagedHomePath
  serializeMutation: <T>(operation: () => Promise<T>) => Promise<T>
  getSnapshot: () => Promise<CodexRateLimitAccountsState>
  toSummary: (account: CodexManagedAccount) => CodexManagedAccountSummary
}

export class CodexResetCreditCoordinator {
  private readonly ledger: CodexResetCreditLedger

  constructor(private readonly dependencies: CodexResetCreditCoordinatorDependencies) {
    this.ledger = new CodexResetCreditLedger(dependencies.store)
  }

  consume(
    idempotencyKey: string,
    expectedScope: CodexResetCreditExpectedScope
  ): Promise<CodexResetCreditConsumeResult> {
    if (this.ledger.error) {
      return Promise.reject(this.ledger.error)
    }
    // Reuse unresolved account attempts even when provider refresh changes the offer revision.
    const found = this.ledger.findAttemptFor(
      idempotencyKey,
      resetScopeKey(expectedScope),
      resetAccountScopeKey(expectedScope)
    )
    if (!found) {
      return this.startAttempt(
        idempotencyKey,
        expectedScope,
        this.ledger.createFresh(idempotencyKey, expectedScope)
      )
    }
    const { idempotencyKey: attemptKey, attempt: existing } = found
    if (attemptKey === idempotencyKey && existing.scopeKey !== resetScopeKey(expectedScope)) {
      return Promise.reject(new Error('That idempotency key belongs to a different reset scope.'))
    }
    if (existing.state === 'settled' && existing.settledOutcome) {
      const outcome = existing.settledOutcome
      return this.dependencies.serializeMutation(async () => {
        const { rateLimits } = await this.validateScope(existing.expectedScope, {
          kind: 'settledReplay'
        })
        return {
          outcome,
          scope: existing.expectedScope,
          codex: await this.dependencies.getSnapshot(),
          rateLimits
        }
      })
    }
    if (existing.promise) {
      return existing.promise as Promise<CodexResetCreditConsumeResult>
    }
    // Keep the original key and scope so the provider sees one operation.
    return this.startAttempt(attemptKey, existing.expectedScope, existing)
  }

  discardForRemovedAccount(accountId: string): Promise<void> {
    return this.ledger.discardForRemovedAccount(accountId)
  }

  private startAttempt(
    idempotencyKey: string,
    expectedScope: CodexResetCreditExpectedScope,
    attempt: CodexResetCreditAttempt
  ): Promise<CodexResetCreditConsumeResult> {
    const promise = this.dependencies.serializeMutation(
      async (): Promise<CodexResetCreditConsumeResult> => {
        if (this.ledger.error) {
          throw this.ledger.error
        }
        const isFresh = attempt.state === 'fresh'
        let validation: { managedHomePath: string; rateLimits: RateLimitState }
        try {
          validation = await this.validateScope(expectedScope, {
            kind: 'providerMutation',
            requireCurrentOffer: isFresh
          })
        } catch (error) {
          if (isFresh && error instanceof CodexResetCreditScopeRejection) {
            this.ledger.releaseFresh(idempotencyKey, attempt)
            return {
              status: 'rejectedBeforeProvider',
              retryDisposition: 'discardAttempt',
              reason: error.reason,
              scope: expectedScope,
              codex: await this.dependencies.getSnapshot(),
              rateLimits: error.rateLimits
            }
          }
          throw error
        }
        if (isFresh) {
          await this.ledger.markProviderPending(idempotencyKey, attempt)
        }
        const { outcome, state } =
          await this.dependencies.rateLimits.consumeCodexRateLimitResetCredit({
            idempotencyKey,
            target: expectedScope.target,
            codexHomePath: validation.managedHomePath
          })
        // Capture selection and usage before releasing the queue to the next account mutation.
        const result: CodexResetCreditConsumedResult = {
          outcome,
          scope: expectedScope,
          codex: await this.dependencies.getSnapshot(),
          rateLimits: state
        }
        await this.ledger.markSettled(idempotencyKey, attempt, outcome)
        return result
      }
    )
    attempt.promise = promise
    void promise.then(
      () => {
        attempt.promise = null
      },
      () => {
        attempt.promise = null
        if (attempt.state === 'fresh') {
          this.ledger.releaseFresh(idempotencyKey, attempt)
        }
      }
    )
    return promise
  }

  private async validateScope(
    expectedScope: CodexResetCreditExpectedScope,
    validation: CodexResetCreditScopeValidation
  ): Promise<{ managedHomePath: string; rateLimits: RateLimitState }> {
    return validateCodexResetCreditScope(expectedScope, validation, this.dependencies)
  }
}
