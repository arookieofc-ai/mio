import { isCodexAuthError } from '../../../../shared/agent-accounts/codex/codex-auth-errors'
import { accountDistroKey } from '../../../../shared/agent-accounts/runtime-selection'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { ClaudeAccountSelectedHandler } from '../../../../shared/agent-accounts/managed-account-types'
import type {
  ClaudeManagedAccountSummary,
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../../shared/agent-accounts/managed-account-types'
import {
  getSelectedClaudeAccountIdInState,
  type ClaudeAccountSelectionTarget
} from '../../../claude-accounts/selection/runtime-selection'
import { getSelectedCodexAccountIdForTarget } from '../../../codex-accounts/account-management/runtime-selection'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  selectAutomaticAccount,
  type AutomaticAccountCandidate,
  type AutomaticAccountSelection
} from '../../../../shared/agent-accounts/automatic-account-selection'
import type { RuntimeAccountServices } from './runtime-account-snapshots'
import {
  selectHostClaude,
  selectHostCodex,
  type AccountSwitchStore
} from './runtime-manual-account-selection'

export type AutomaticAccountTarget = {
  runtime: 'host' | 'wsl'
  wslDistro: string | null
}

export type RuntimeAutomaticAccountSelection = AutomaticAccountSelection & {
  currentAccountId: string | null
}

function matchesTarget(
  account: {
    managedAuthRuntime?: 'host' | 'wsl'
    managedHomeRuntime?: 'host' | 'wsl'
    wslDistro?: string | null
  },
  target: AutomaticAccountTarget
): boolean {
  const runtime = account.managedAuthRuntime ?? account.managedHomeRuntime ?? 'host'
  if (runtime !== target.runtime) {
    return false
  }
  return (
    runtime === 'host' || accountDistroKey(account.wslDistro) === accountDistroKey(target.wslDistro)
  )
}

function usageForAccount(
  state: RateLimitState,
  provider: 'claude' | 'codex',
  accountId: string,
  target: AutomaticAccountTarget,
  currentAccountId: string | null
): { rateLimits: ProviderRateLimits | null; updatedAt: number } {
  const active = state[provider]
  const readingAccount =
    active?.usageMetadata?.readingAccount ?? active?.usageMetadata?.authFailureAccount
  const readingMatchesTarget =
    readingAccount?.runtime === target.runtime &&
    (target.runtime === 'host' ||
      accountDistroKey(readingAccount.wslDistro) === accountDistroKey(target.wslDistro))
  if (active && readingMatchesTarget && readingAccount?.accountId === accountId) {
    return { rateLimits: active, updatedAt: active.updatedAt }
  }
  if (active && !readingAccount && currentAccountId === accountId) {
    return { rateLimits: active, updatedAt: active.updatedAt }
  }
  const inactive =
    provider === 'claude' ? state.inactiveClaudeAccounts : state.inactiveCodexAccounts
  const cached = inactive.find((entry) => entry.accountId === accountId)
  return {
    rateLimits: cached?.rateLimits ?? null,
    updatedAt: cached?.updatedAt ?? cached?.rateLimits?.updatedAt ?? 0
  }
}

function usageFailureStatus(
  rateLimits: ProviderRateLimits | null
): AutomaticAccountCandidate['status'] {
  const failureKind = rateLimits?.usageMetadata?.failureKind
  if (
    isCodexAuthError(rateLimits?.error) ||
    [
      'missing-credentials',
      'stale-token',
      'refreshable-credentials-without-token',
      'delegated-refresh-required',
      'missing-scope'
    ].includes(failureKind ?? '')
  ) {
    return 'auth-failed'
  }
  if (failureKind === 'no-subscription') {
    return 'plan-inactive'
  }
  return 'ready'
}

function claudeCandidateStatus(
  account: ClaudeManagedAccountSummary
): AutomaticAccountCandidate['status'] {
  if (account.apiAccount || account.runsOnSystemDefault) {
    return 'disabled'
  }
  if (account.needsSignIn || account.mismatchedLogin) {
    return 'auth-failed'
  }
  if (account.authMethod !== 'subscription-oauth') {
    return 'plan-inactive'
  }
  return 'ready'
}

function claudeCandidates(
  snapshot: ClaudeRateLimitAccountsState,
  state: RateLimitState,
  target: AutomaticAccountTarget,
  currentAccountId: string | null
): AutomaticAccountCandidate[] {
  return snapshot.accounts.flatMap((account, stableOrder) => {
    if (!matchesTarget(account, target)) {
      return []
    }
    const usage = usageForAccount(state, 'claude', account.id, target, currentAccountId)
    const status = claudeCandidateStatus(account)
    return [
      {
        accountId: account.id,
        ...(account.apiAccount ? { apiAccount: true as const } : {}),
        status: status === 'ready' ? usageFailureStatus(usage.rateLimits) : status,
        rateLimits: usage.rateLimits,
        updatedAt: usage.updatedAt,
        currentlySelected: account.id === currentAccountId,
        stableOrder
      }
    ]
  })
}

function codexCandidates(
  snapshot: CodexRateLimitAccountsState,
  state: RateLimitState,
  target: AutomaticAccountTarget,
  currentAccountId: string | null
): AutomaticAccountCandidate[] {
  return snapshot.accounts.flatMap((account, stableOrder) => {
    if (!matchesTarget(account, target)) {
      return []
    }
    const usage = usageForAccount(state, 'codex', account.id, target, currentAccountId)
    return [
      {
        accountId: account.id,
        ...(account.apiAccount ? { apiAccount: true as const } : {}),
        status: usageFailureStatus(usage.rateLimits),
        rateLimits: usage.rateLimits,
        updatedAt: usage.updatedAt,
        currentlySelected: account.id === currentAccountId,
        stableOrder
      }
    ]
  })
}

export async function resolveRuntimeAutomaticAccount(
  services: RuntimeAccountServices,
  provider: 'claude' | 'codex',
  target: AutomaticAccountTarget
): Promise<RuntimeAutomaticAccountSelection> {
  const rateLimitState = services.rateLimits.getState()
  if (provider === 'claude') {
    const snapshot = services.claudeAccounts.listAccounts()
    const currentAccountId = getSelectedClaudeAccountIdInState(snapshot, target)
    return {
      currentAccountId,
      ...selectAutomaticAccount(
        claudeCandidates(snapshot, rateLimitState, target, currentAccountId)
      )
    }
  }
  const snapshot = await services.codexAccounts.listAccounts()
  const currentAccountId = getSelectedCodexAccountIdForTarget(
    {
      activeCodexManagedAccountId: snapshot.activeAccountId,
      activeCodexManagedAccountIdsByRuntime: snapshot.activeAccountIdsByRuntime
    },
    target
  )
  return {
    currentAccountId,
    ...selectAutomaticAccount(codexCandidates(snapshot, rateLimitState, target, currentAccountId))
  }
}

export async function selectRuntimeAutomaticAccount(
  services: RuntimeAccountServices,
  provider: 'claude' | 'codex',
  target: AutomaticAccountTarget,
  apply: (accountId: string) => Promise<unknown>
): Promise<RuntimeAutomaticAccountSelection> {
  const selection = await resolveRuntimeAutomaticAccount(services, provider, target)
  if (selection.accountId && selection.accountId !== selection.currentAccountId) {
    await apply(selection.accountId)
  }
  return selection
}

export function selectRuntimeAutomaticAccountForController(
  services: RuntimeAccountServices,
  provider: 'claude' | 'codex',
  target: AutomaticAccountTarget,
  onClaudeAccountSelected: ClaudeAccountSelectedHandler,
  getStore?: () => AccountSwitchStore | null
): Promise<RuntimeAutomaticAccountSelection> {
  return selectRuntimeAutomaticAccount(services, provider, target, (accountId) =>
    provider === 'claude'
      ? selectHostClaude(services.claudeAccounts, onClaudeAccountSelected, getStore, accountId, {
          target,
          by: 'automatic',
          movesRunningSessions: true
        })
      : selectHostCodex(services.codexAccounts, getStore, accountId, target, 'automatic')
  )
}

export async function selectAutomaticAccountForFreshLocalSession(
  accounts: {
    selectAutomaticAccount: (
      provider: 'claude' | 'codex',
      target: AutomaticAccountTarget
    ) => Promise<unknown>
  },
  input: { agent: string; account?: unknown; resumeFrom?: unknown },
  location: { executionHostId: string; wslDistro: string | null }
): Promise<void> {
  if (
    input.account !== undefined ||
    input.resumeFrom !== undefined ||
    location.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
    (input.agent !== 'claude' && input.agent !== 'codex')
  ) {
    return
  }
  await accounts.selectAutomaticAccount(input.agent, {
    runtime: location.wslDistro ? 'wsl' : 'host',
    wslDistro: location.wslDistro
  })
}

export function automaticAccountTarget(
  target: ClaudeAccountSelectionTarget | CodexAccountSelectionTarget
): AutomaticAccountTarget {
  return {
    runtime: target.runtime === 'wsl' ? 'wsl' : 'host',
    wslDistro: target.runtime === 'wsl' ? target.wslDistro?.trim() || null : null
  }
}
