import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import {
  withMatchingHostPick,
  type CodexManagedAccount,
  type CodexManagedAccountRuntimeSelection,
  type HostAccountPickCause
} from '../../../shared/agent-accounts/managed-account-types'
import { resolveAccountRuntimeSelection } from '../../../shared/agent-accounts/runtime-selection'
import {
  normalizeCodexAccountSelectionTarget,
  type CodexAccountSelectionTarget,
  type NormalizedCodexAccountSelectionTarget
} from '../../../shared/agent-accounts/codex/codex-selection-lane'
import {
  pruneInvalidRuntimeSelection,
  removeAccountIdFromSelection,
  setSelectedAccountIdForTarget
} from '../../providers/accounts/managed-account-runtime-selection'

type CodexAccountSelectionSettings = Partial<
  Pick<GlobalSettings, 'activeCodexManagedAccountId' | 'activeCodexManagedAccountIdsByRuntime'>
>

export function normalizeCodexRuntimeSelection(
  settings: CodexAccountSelectionSettings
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
  const normalized = normalizeCodexAccountSelectionTarget(target)
  return setSelectedAccountIdForTarget(selection, accountId, normalized, by)
}

export function removeCodexAccountIdFromSelection(
  selection: CodexManagedAccountRuntimeSelection,
  accountId: string
): CodexManagedAccountRuntimeSelection {
  return removeAccountIdFromSelection(selection, accountId)
}

export function pruneInvalidCodexRuntimeSelection(
  selection: CodexManagedAccountRuntimeSelection,
  accounts: CodexManagedAccount[]
): CodexManagedAccountRuntimeSelection {
  return pruneInvalidRuntimeSelection(selection, accounts, getCodexSelectionTargetForAccount)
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
