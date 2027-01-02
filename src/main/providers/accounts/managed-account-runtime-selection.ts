import type { LocalAccountRuntimeTarget } from '../../../shared/agent-accounts/local-account-runtime'
import {
  withMatchingHostPick,
  type HostAccountPickCause,
  type ManagedAccountRuntimeSelection
} from '../../../shared/agent-accounts/managed-account-types'
import {
  accountDistroKey,
  setAccountRuntimeSelection
} from '../../../shared/agent-accounts/runtime-selection'

export function setSelectedAccountIdForTarget(
  selection: ManagedAccountRuntimeSelection,
  accountId: string | null,
  target: LocalAccountRuntimeTarget,
  by?: HostAccountPickCause
): ManagedAccountRuntimeSelection {
  const { host, wsl } = setAccountRuntimeSelection(selection, accountId, target)
  const hostPick = target.runtime === 'host' && by ? { id: accountId, by } : selection.hostPick
  return withMatchingHostPick(host, wsl, hostPick)
}

export function removeAccountIdFromSelection(
  selection: ManagedAccountRuntimeSelection,
  accountId: string
): ManagedAccountRuntimeSelection {
  const nextWsl: Record<string, string | null> = {}
  for (const [distro, selectedId] of Object.entries(selection.wsl)) {
    nextWsl[distro] = selectedId === accountId ? null : selectedId
  }
  const host = selection.host === accountId ? null : selection.host
  return withMatchingHostPick(host, nextWsl, selection.hostPick)
}

export function pruneInvalidRuntimeSelection<Account extends { id: string }>(
  selection: ManagedAccountRuntimeSelection,
  accounts: readonly Account[],
  targetForAccount: (account: Account) => Partial<LocalAccountRuntimeTarget>
): ManagedAccountRuntimeSelection {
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
    const target = account && targetForAccount(account)
    nextWsl[distroKey] =
      target &&
      target.runtime === 'wsl' &&
      accountDistroKey(target.wslDistro) === accountDistroKey(distroKey)
        ? accountId
        : null
  }
  const host =
    hostAccount && targetForAccount(hostAccount).runtime !== 'wsl' ? selection.host : null
  return withMatchingHostPick(host, nextWsl, selection.hostPick)
}
