import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import {
  withMatchingHostPick,
  type CodexManagedAccount,
  type CodexManagedAccountRuntimeSelection,
  type HostAccountPickCause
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

type CodexAccountSelectionSettings = Partial<
  Pick<GlobalSettings, 'activeCodexManagedAccountId' | 'activeCodexManagedAccountIdsByRuntime'>
>

export function normalizeCodexRuntimeSelection(
  settings: Partial<
    Pick<GlobalSettings, 'activeCodexManagedAccountId' | 'activeCodexManagedAccountIdsByRuntime'>
  >
): CodexManagedAccountRuntimeSelection {
  const host =
    settings.activeCodexManagedAccountIdsByRuntime?.host ??
    settings.activeCodexManagedAccountId ??
    null
  return withMatchingHostPick(
    host,
    { ...settings.activeCodexManagedAccountIdsByRuntime?.wsl },
    settings.activeCodexManagedAccountIdsByRuntime?.hostPick
  )
}

export function restoreCodexHostPickAfterReauthentication(
  currentSettings: CodexAccountSelectionSettings,
  initialSettings: CodexAccountSelectionSettings,
  activateAfterLogin: boolean
): CodexManagedAccountRuntimeSelection {
  const current = normalizeCodexRuntimeSelection(currentSettings)
  return !activateAfterLogin && !current.hostPick
    ? {
        ...current,
        hostPick: normalizeCodexRuntimeSelection(initialSettings).hostPick
      }
    : current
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
  target?: CodexAccountSelectionTarget | null,
  by?: HostAccountPickCause
): CodexManagedAccountRuntimeSelection {
  const normalizedTarget = normalizeCodexAccountSelectionTarget(target)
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

export function removeCodexAccountIdFromSelection(
  selection: CodexManagedAccountRuntimeSelection,
  accountId: string
): CodexManagedAccountRuntimeSelection {
  const nextWsl: Record<string, string | null> = {}
  for (const [distro, selectedId] of Object.entries(selection.wsl)) {
    nextWsl[distro] = selectedId === accountId ? null : selectedId
  }
  const host = selection.host === accountId ? null : selection.host
  return withMatchingHostPick(host, nextWsl, selection.hostPick)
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
  const host =
    hostAccount && getCodexSelectionTargetForAccount(hostAccount).runtime === 'host'
      ? selection.host
      : null
  return withMatchingHostPick(host, nextWsl, selection.hostPick)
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
