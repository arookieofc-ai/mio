import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import type {
  CodexManagedAccount,
  CodexManagedAccountRuntimeSelection
} from '../../../shared/agent-accounts/managed-account-types'
import {
  accountDistroKey,
  resolveAccountRuntimeSelection,
  setAccountRuntimeSelection
} from '../../../shared/agent-accounts/runtime-selection'
import {
  normalizeCodexAccountSelectionTarget,
  type CodexAccountSelectionTarget,
  type NormalizedCodexAccountSelectionTarget
} from '../../../shared/agent-accounts/codex/codex-selection-lane'

export function normalizeCodexRuntimeSelection(
  settings: Partial<
    Pick<GlobalSettings, 'activeCodexManagedAccountId' | 'activeCodexManagedAccountIdsByRuntime'>
  >
): CodexManagedAccountRuntimeSelection {
  return {
    host:
      settings.activeCodexManagedAccountIdsByRuntime?.host ??
      settings.activeCodexManagedAccountId ??
      null,
    wsl: { ...settings.activeCodexManagedAccountIdsByRuntime?.wsl }
  }
}

export function getSelectedCodexAccountIdForTarget(
  settings: Pick<
    GlobalSettings,
    'activeCodexManagedAccountId' | 'activeCodexManagedAccountIdsByRuntime'
  >,
  target?: CodexAccountSelectionTarget | null
): string | null {
  const result = resolveAccountRuntimeSelection(
    normalizeCodexRuntimeSelection(settings),
    normalizeCodexAccountSelectionTarget(target)
  )
  return result.kind === 'selected' ? result.accountId : null
}

export function setSelectedCodexAccountIdForTarget(
  selection: CodexManagedAccountRuntimeSelection,
  accountId: string | null,
  target?: CodexAccountSelectionTarget | null
): CodexManagedAccountRuntimeSelection {
  return setAccountRuntimeSelection(
    selection,
    accountId,
    normalizeCodexAccountSelectionTarget(target)
  )
}

export function removeCodexAccountIdFromSelection(
  selection: CodexManagedAccountRuntimeSelection,
  accountId: string
): CodexManagedAccountRuntimeSelection {
  const nextWsl: Record<string, string | null> = {}
  for (const [distro, selectedId] of Object.entries(selection.wsl)) {
    nextWsl[distro] = selectedId === accountId ? null : selectedId
  }
  return {
    host: selection.host === accountId ? null : selection.host,
    wsl: nextWsl
  }
}

export function pruneInvalidCodexRuntimeSelection(
  selection: CodexManagedAccountRuntimeSelection,
  accounts: CodexManagedAccount[]
): CodexManagedAccountRuntimeSelection {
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
    const target = account && getCodexSelectionTargetForAccount(account)
    nextWsl[distroKey] =
      target &&
      target.runtime === 'wsl' &&
      accountDistroKey(target.wslDistro) === accountDistroKey(distroKey)
        ? accountId
        : null
  }
  return {
    host:
      hostAccount && getCodexSelectionTargetForAccount(hostAccount).runtime === 'host'
        ? selection.host
        : null,
    wsl: nextWsl
  }
}

export function getCodexSelectionTargetForAccount(
  account: CodexManagedAccount
): NormalizedCodexAccountSelectionTarget {
  const unc = parseWslUncPath(account.managedHomePath)
  if (account.managedHomeRuntime === 'wsl' || unc) {
    return { runtime: 'wsl', wslDistro: account.wslDistro?.trim() || unc?.distro || null }
  }
  return { runtime: 'host', wslDistro: null }
}
