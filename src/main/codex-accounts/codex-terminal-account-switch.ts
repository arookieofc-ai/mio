import type { CodexRateLimitAccountsState } from '../../shared/agent-accounts/managed-account-types'
import { codexAuthIdentityContradictsAccount } from './credentials/codex-auth-identity'
import type { CodexAccountIdentity } from './credentials/codex-account-identity'
import type { CodexManagedHomePath } from './managed-homes/codex-managed-home-path'
import type { CodexAccountSelection } from './account-management/codex-account-selection'

export async function readCodexTerminalSwitchAccounts(
  selection: CodexAccountSelection,
  managedHomePaths: CodexManagedHomePath,
  identity: CodexAccountIdentity
): Promise<CodexRateLimitAccountsState> {
  const snapshot = await selection.snapshot()
  const verified = await Promise.all(
    snapshot.accounts.map(async (summary) => {
      if (summary.apiAccount || summary.managedHomeRuntime === 'wsl') {
        return false
      }
      try {
        const account = selection.requireAccount(summary.id)
        const home = managedHomePaths.assertHostOwnership(account.managedHomePath, account.id)
        const accountIdentity = await identity.readFromTrustedHome(home)
        return (
          Boolean(accountIdentity.email || accountIdentity.providerAccountId) &&
          !codexAuthIdentityContradictsAccount(accountIdentity, account)
        )
      } catch {
        return false
      }
    })
  )
  return { ...snapshot, accounts: snapshot.accounts.filter((_, index) => verified[index]) }
}
