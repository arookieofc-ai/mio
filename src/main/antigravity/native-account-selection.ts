import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { AntigravityNativeCredential } from './native-credential-codec'
import type {
  AntigravityAccountStore,
  AntigravityAccountVault,
  StoredAntigravityAccount
} from './native-account-store'
import { openSwitchTracker, type AntigravityLaunchRestore } from './native-account-drift'
import type { AntigravityAccountSwitchedCallback } from './native-account-service'

type SwitchResult = { readback: AntigravityNativeCredential; switching: boolean }

export type AntigravityAccountSelectionDeps = {
  store: AntigravityAccountStore
  launchRestore?: AntigravityLaunchRestore
  withVaultWrite: <T>(operation: () => Promise<T>) => Promise<T>
  reconcile: (
    selectedId?: string
  ) => Promise<{ vault: AntigravityAccountVault; current: AntigravityNativeCredential | null }>
  switchNative: (
    selected: StoredAntigravityAccount,
    current: AntigravityNativeCredential | null,
    wrote?: () => void,
    beforeWrite?: () => void,
    onReadback?: () => () => void
  ) => Promise<SwitchResult>
  matches: (account: StoredAntigravityAccount, current: AntigravityNativeCredential) => boolean
  updateSnapshot: (vault: AntigravityAccountVault, current: AntigravityNativeCredential) => unknown
  state: (args: {
    vault: AntigravityAccountVault
    current: AntigravityNativeCredential | null
  }) => AntigravityAccountState
}

export async function selectAntigravityAccount(
  deps: AntigravityAccountSelectionDeps,
  id: string,
  switched?: AntigravityAccountSwitchedCallback,
  beforeWrite?: () => void
): Promise<AntigravityAccountState> {
  const { vault, current } = await deps.reconcile(id)
  const selected = vault.accounts.find((account) => account.id === id)
  if (!selected) {
    throw new Error('Antigravity account was not found.')
  }
  const previousSelected = vault.selectedAccountId ?? null
  const previousNative = current
    ? (vault.accounts.find((account) => deps.matches(account, current))?.id ?? null)
    : null
  if (beforeWrite && (!previousNative || previousNative !== previousSelected)) {
    throw new Error('terminal_switch_login_changed')
  }
  beforeWrite?.()
  let reported = false
  const wrote = () => {
    reported = true
    switched?.(previousSelected === id ? previousNative : previousSelected, {
      displacedNativeAccountId: previousNative,
      previousSelectedAccountId: previousSelected,
      wroteNative: true
    })
  }
  const sw = openSwitchTracker(deps.launchRestore, id)
  const readback = await deps
    .switchNative(selected, current, wrote, beforeWrite, sw.onReadback)
    .then((result) => result.readback)
    .catch((error: unknown) => {
      try {
        sw.rethrow(reported && previousSelected === id, error)
      } finally {
        sw.end?.()
      }
      throw error
    })
  let latestPrevious: string | null = null
  const latest = await deps
    .withVaultWrite(async () => {
      const next = await deps.store.read()
      if (!next.accounts.some((account) => account.id === id && deps.matches(account, readback))) {
        throw new Error('Antigravity snapshots changed during selection; refresh before retrying.')
      }
      latestPrevious = next.selectedAccountId ?? null
      next.selectedAccountId = id
      deps.updateSnapshot(next, readback)
      if (latestPrevious === id) {
        deps.launchRestore?.onLoginObserved?.(id, sw.observedAt(), { sync: false })
      }
      await deps.store.write(next)
      return next
    })
    .catch((error: unknown) => sw.rethrow(previousSelected === id, error))
    .finally(() => sw.end?.())
  if (!reported && latestPrevious !== id) {
    switched?.(latestPrevious)
  }
  return deps.state({ vault: latest, current: readback })
}

export async function removeAntigravityAccount(
  deps: AntigravityAccountSelectionDeps,
  id: string
): Promise<AntigravityAccountState> {
  const { vault, current } = await deps.reconcile()
  const account = vault.accounts.find((entry) => entry.id === id)
  if (!account) {
    throw new Error('Antigravity account was not found.')
  }
  if (current && deps.matches(account, current)) {
    throw new Error('Switch agy to another account before removing the one it is signed in to.')
  }
  const updatedVault = await deps.withVaultWrite(async () => {
    const latest = await deps.store.read()
    latest.accounts = latest.accounts.filter((entry) => entry.id !== id)
    if (latest.selectedAccountId === id) {
      latest.selectedAccountId = null
    }
    await deps.store.write(latest)
    return latest
  })
  return deps.state({ vault: updatedVault, current })
}
