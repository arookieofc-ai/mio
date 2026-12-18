import type { LocalAccountRuntimeTarget } from './local-account-runtime'
import type { ManagedAccountRuntimeSelection } from './managed-account-types'

type AccountSelection = { kind: 'selected'; accountId: string | null } | { kind: 'conflict' }

export function accountDistroKey(distro: string | null | undefined): string {
  return distro?.trim().toLowerCase() || '__default__'
}

/** An unresolved default distro cannot authorize a write to every WSL slot. */
export function isConcreteAccountTarget(target: {
  runtime: 'host' | 'wsl'
  wslDistro?: string | null
}): boolean {
  return target.runtime === 'host' || accountDistroKey(target.wslDistro) !== '__default__'
}

/** Exact saved spelling wins; ambiguous aliases are distinct from System default. */
export function resolveAccountRuntimeSelection(
  selection: ManagedAccountRuntimeSelection,
  target: LocalAccountRuntimeTarget
): AccountSelection {
  const distro = target.wslDistro?.trim() || null
  if (target.runtime === 'host') {
    return { kind: 'selected', accountId: selection.host }
  }
  if (distro) {
    if (Object.hasOwn(selection.wsl, distro)) {
      return { kind: 'selected', accountId: selection.wsl[distro] ?? null }
    }
    const ids = new Set(
      Object.entries(selection.wsl)
        .filter(([key]) => accountDistroKey(key) === accountDistroKey(distro))
        .map(([, id]) => id)
    )
    return ids.size > 1
      ? { kind: 'conflict' }
      : { kind: 'selected', accountId: ids.values().next().value ?? null }
  }
  const ids = new Set(Object.values(selection.wsl).filter(Boolean))
  const defaultId = selection.wsl.__default__
  return defaultId || ids.size <= 1
    ? { kind: 'selected', accountId: defaultId ?? ids.values().next().value ?? null }
    : { kind: 'conflict' }
}

export function setAccountRuntimeSelection(
  selection: ManagedAccountRuntimeSelection,
  accountId: string | null,
  target: LocalAccountRuntimeTarget
): ManagedAccountRuntimeSelection {
  if (target.runtime === 'host') {
    return { host: accountId, wsl: { ...selection.wsl } }
  }
  const allDistros = accountId === null && target.wslDistro === null
  const key = accountDistroKey(target.wslDistro)
  const wsl = { ...selection.wsl }
  const matches = Object.keys(wsl).filter((saved) => allDistros || accountDistroKey(saved) === key)
  // Keep existing spelling for older clients and reconcile aliases on explicit selection.
  if (!allDistros && matches.length === 0) {
    return { host: selection.host, wsl: { ...wsl, [target.wslDistro ?? '__default__']: accountId } }
  }
  for (const saved of matches) {
    wsl[saved] = accountId
  }
  return { host: selection.host, wsl }
}
