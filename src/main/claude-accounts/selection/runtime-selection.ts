import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  accountDistroKey as getClaudeWslSelectionKey,
  resolveAccountRuntimeSelection,
  setAccountRuntimeSelection
} from '../../../shared/agent-accounts/runtime-selection'
import {
  withMatchingHostPick,
  type ClaudeManagedAccount,
  type ClaudeManagedAccountRuntimeSelection,
  type ClaudeRateLimitAccountsState,
  type HostAccountPickCause
} from '../../../shared/agent-accounts/managed-account-types'

export { getClaudeWslSelectionKey }

export type ClaudeAccountSelectionTarget = {
  runtime?: 'host' | 'wsl'
  wslDistro?: string | null
}

export type NormalizedClaudeAccountSelectionTarget = {
  runtime: 'host' | 'wsl'
  wslDistro: string | null
}

export function normalizeClaudeAccountSelectionTarget(
  target?: ClaudeAccountSelectionTarget | null
): NormalizedClaudeAccountSelectionTarget {
  if (target?.runtime === 'wsl') {
    return {
      runtime: 'wsl',
      wslDistro: normalizeWslDistro(target.wslDistro)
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

export function normalizeClaudeRuntimeSelection(
  settings: Partial<
    Pick<GlobalSettings, 'activeClaudeManagedAccountId' | 'activeClaudeManagedAccountIdsByRuntime'>
  >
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
  settings: Partial<
    Pick<GlobalSettings, 'activeClaudeManagedAccountId' | 'activeClaudeManagedAccountIdsByRuntime'>
  >,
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
  const normalizedTarget = normalizeClaudeAccountSelectionTarget(target)
  if (normalizedTarget.runtime === 'host') {
    const nextPick = by ? { id: accountId, by } : selection.hostPick
    return withMatchingHostPick(accountId, { ...selection.wsl }, nextPick)
  }
  return withMatchingHostPick(
    selection.host,
    setAccountRuntimeSelection(selection, accountId, normalizedTarget).wsl,
    selection.hostPick
  )
}

export function removeClaudeAccountIdFromSelection(
  selection: ClaudeManagedAccountRuntimeSelection,
  accountId: string
): ClaudeManagedAccountRuntimeSelection {
  const nextWsl: Record<string, string | null> = {}
  for (const [distro, selectedId] of Object.entries(selection.wsl)) {
    nextWsl[distro] = selectedId === accountId ? null : selectedId
  }
  const host = selection.host === accountId ? null : selection.host
  return withMatchingHostPick(host, nextWsl, selection.hostPick)
}

export function pruneInvalidClaudeRuntimeSelection(
  selection: ClaudeManagedAccountRuntimeSelection,
  accounts: ClaudeManagedAccount[]
): ClaudeManagedAccountRuntimeSelection {
  const hostAccount = selection.host
    ? accounts.find((account) => account.id === selection.host)
    : null
  const nextWsl: Record<string, string | null> = {}
  for (const [distroKey, accountId] of Object.entries(selection.wsl)) {
    if (!accountId) {
      nextWsl[distroKey] = null
      continue
    }
    const account = accounts.find((entry) => entry.id === accountId)
    nextWsl[distroKey] =
      account &&
      account.managedAuthRuntime === 'wsl' &&
      getClaudeWslSelectionKey(account.wslDistro) === getClaudeWslSelectionKey(distroKey)
        ? accountId
        : null
  }
  const host = hostAccount && hostAccount.managedAuthRuntime !== 'wsl' ? selection.host : null
  return withMatchingHostPick(host, nextWsl, selection.hostPick)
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

function normalizeWslDistro(wslDistro: string | null | undefined): string | null {
  const trimmed = wslDistro?.trim()
  return trimmed ? trimmed : null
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
