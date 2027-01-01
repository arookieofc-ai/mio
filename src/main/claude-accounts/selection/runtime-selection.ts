import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { LocalAccountRuntimeTarget } from '../../../shared/agent-accounts/local-account-runtime'
import {
  accountDistroKey as getClaudeWslSelectionKey,
  resolveAccountRuntimeSelection
} from '../../../shared/agent-accounts/runtime-selection'
import {
  withMatchingHostPick,
  type ClaudeManagedAccount,
  type ClaudeManagedAccountRuntimeSelection,
  type ClaudeRateLimitAccountsState,
  type HostAccountPickCause
} from '../../../shared/agent-accounts/managed-account-types'
import {
  pruneInvalidRuntimeSelection,
  removeAccountIdFromSelection,
  setSelectedAccountIdForTarget
} from '../../providers/accounts/managed-account-runtime-selection'

export { getClaudeWslSelectionKey }

export type ClaudeAccountSelectionTarget = Partial<LocalAccountRuntimeTarget>
export type NormalizedClaudeAccountSelectionTarget = LocalAccountRuntimeTarget

export function normalizeClaudeAccountSelectionTarget(
  target?: ClaudeAccountSelectionTarget | null
): NormalizedClaudeAccountSelectionTarget {
  if (target?.runtime === 'wsl') {
    return {
      runtime: 'wsl',
      wslDistro: target.wslDistro?.trim() || null
    }
  }
  return { runtime: 'host', wslDistro: null }
}

export function getClaudeSignInTarget(
  request: ClaudeAccountSelectionTarget,
  saved?: ClaudeManagedAccount | null
): ClaudeAccountSelectionTarget {
  if (saved?.apiAccount) {
    throw new Error('Edit this Claude API account to update its key.')
  }
  if (saved) {
    return getClaudeSelectionTargetForAccount(saved)
  }
  const target = normalizeClaudeAccountSelectionTarget(request)
  if (target.runtime === 'wsl' && !target.wslDistro) {
    throw new Error('Choose a WSL distro before signing in.')
  }
  return target.runtime === 'wsl'
    ? { runtime: 'wsl', wslDistro: target.wslDistro }
    : { runtime: 'host' }
}

type ClaudeAccountSelectionSettings = Partial<
  Pick<GlobalSettings, 'activeClaudeManagedAccountId' | 'activeClaudeManagedAccountIdsByRuntime'>
>

export function normalizeClaudeRuntimeSelection(
  settings: ClaudeAccountSelectionSettings
): ClaudeManagedAccountRuntimeSelection {
  const host =
    settings.activeClaudeManagedAccountIdsByRuntime?.host ??
    settings.activeClaudeManagedAccountId ??
    null
  return withMatchingHostPick(
    host,
    { ...settings.activeClaudeManagedAccountIdsByRuntime?.wsl },
    settings.activeClaudeManagedAccountIdsByRuntime?.hostPick
  )
}

export function getSelectedClaudeAccountIdForTarget(
  settings: ClaudeAccountSelectionSettings,
  target?: ClaudeAccountSelectionTarget | null
): string | null {
  const result = resolveAccountRuntimeSelection(
    normalizeClaudeRuntimeSelection(settings),
    normalizeClaudeAccountSelectionTarget(target)
  )
  return result.kind === 'selected' ? result.accountId : null
}

export function setSelectedClaudeAccountIdForTarget(
  selection: ClaudeManagedAccountRuntimeSelection,
  accountId: string | null,
  target?: ClaudeAccountSelectionTarget | null,
  by?: HostAccountPickCause
): ClaudeManagedAccountRuntimeSelection {
  const normalized = normalizeClaudeAccountSelectionTarget(target)
  return setSelectedAccountIdForTarget(selection, accountId, normalized, by)
}

export function removeClaudeAccountIdFromSelection(
  selection: ClaudeManagedAccountRuntimeSelection,
  accountId: string
): ClaudeManagedAccountRuntimeSelection {
  return removeAccountIdFromSelection(selection, accountId)
}

export function pruneInvalidClaudeRuntimeSelection(
  selection: ClaudeManagedAccountRuntimeSelection,
  accounts: ClaudeManagedAccount[]
): ClaudeManagedAccountRuntimeSelection {
  return pruneInvalidRuntimeSelection(selection, accounts, getClaudeSelectionTargetForAccount)
}

export function getClaudeSelectionTargetForAccount(
  account: Pick<ClaudeManagedAccount, 'managedAuthRuntime' | 'wslDistro'>,
  target?: ClaudeAccountSelectionTarget
): ClaudeAccountSelectionTarget {
  const runtime = account.managedAuthRuntime ?? 'host'
  if (target) {
    const requested = normalizeClaudeAccountSelectionTarget(target)
    if (
      requested.runtime !== runtime ||
      (requested.wslDistro !== null &&
        getClaudeWslSelectionKey(requested.wslDistro) !==
          getClaudeWslSelectionKey(account.wslDistro))
    ) {
      throw new Error('That Claude account belongs to a different runtime.')
    }
  }
  return runtime === 'wsl' ? { runtime, wslDistro: account.wslDistro ?? null } : { runtime }
}

export function findClaudeAccount(
  settings: Pick<GlobalSettings, 'claudeManagedAccounts'>,
  accountId: string
): ClaudeManagedAccount | undefined {
  return settings.claudeManagedAccounts.find((account) => account.id === accountId)
}

/** The selection for `target` as an accounts state reports it. */
export function getSelectedClaudeAccountIdInState(
  state: Pick<ClaudeRateLimitAccountsState, 'activeAccountId' | 'activeAccountIdsByRuntime'>,
  target: ClaudeAccountSelectionTarget
): string | null {
  return getSelectedClaudeAccountIdForTarget(
    {
      activeClaudeManagedAccountId: state.activeAccountId,
      activeClaudeManagedAccountIdsByRuntime: state.activeAccountIdsByRuntime
    },
    target
  )
}
