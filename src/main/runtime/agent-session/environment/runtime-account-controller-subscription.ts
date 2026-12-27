import type { RuntimeAccountServices, AccountsSnapshot } from './runtime-account-snapshots'
import { readStreamDataAccountsSnapshot } from './runtime-account-snapshots'
import { subscribeRuntimeAccountChanges } from './runtime-account-change-subscription'
import type { AccountSwitchStore } from './runtime-manual-account-selection'

export function subscribeRuntimeAccountControllerChanges(
  services: RuntimeAccountServices,
  stream: () => Promise<AccountsSnapshot>,
  getStore: (() => AccountSwitchStore | null) | undefined,
  listener: (snapshot: AccountsSnapshot) => void
): () => void {
  return subscribeRuntimeAccountChanges(
    services,
    {
      stream,
      dataAccounts: () => readStreamDataAccountsSnapshot(),
      watchOrder: (changed) =>
        getStore?.()?.onSettingsChanged?.((updates) => {
          if (updates.providerAccountOrder !== undefined) {
            changed()
          }
        })
    },
    listener
  )
}
