import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import { claudeAccountIdentityKey } from '../../../shared/claude-account-identity'
import { isSameClaudeLogin, type ClaudeFolderLogin } from '../sign-in/claude-account-folder'

/** Whether a folder login belongs to `account` rather than another identity or saved row. */
export function isClaudeFolderLoginForAccount(
  accounts: readonly ClaudeManagedAccount[],
  account: ClaudeManagedAccount,
  login: ClaudeFolderLogin
): boolean {
  if (!isSameClaudeLogin(account, login)) {
    return false
  }
  if (!account.organizationUuid && login.organizationUuid) {
    const key = claudeAccountIdentityKey({
      email: login.email,
      organizationUuid: login.organizationUuid,
      managedAuthRuntime: account.managedAuthRuntime ?? 'host',
      wslDistro: account.wslDistro ?? null
    })
    if (
      key &&
      accounts.some((other) => other.id !== account.id && claudeAccountIdentityKey(other) === key)
    ) {
      return false
    }
  }
  return true
}
