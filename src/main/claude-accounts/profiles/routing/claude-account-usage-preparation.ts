import type { ClaudeProfileRouter } from './claude-profile-router'
import type { ClaudeRuntimeAuthPreparation } from '../../runtime-auth/runtime-auth-types'
import type { ClaudeManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../shared/agent-accounts/host-system-default-usage'
import { CLAUDE_ACCOUNT_NEEDS_SIGN_IN_MESSAGE } from '../../../../shared/agent-accounts/claude/claude-sign-in-link'
import { isClaudeFolderLoginForAccount } from '../../selection/claude-folder-login-identity'
import {
  claudeStateFileAsync,
  isSameClaudeLogin,
  readClaudeFolderLoginAsync
} from '../../sign-in/claude-account-folder'

export function claudeProfileUsage(
  router: Pick<ClaudeProfileRouter, 'savedAccount'>,
  accountId: string
): Pick<ClaudeRuntimeAuthPreparation, 'readingAccount' | 'provenance'> {
  const account = router.savedAccount(accountId)
  return {
    provenance: `profile:${accountId}`,
    readingAccount: {
      accountId,
      runtime: 'host',
      wslDistro: null,
      ...(account?.apiAccount ? { apiAccount: true } : {})
    }
  }
}

/** Non-blocking mismatch check for active rate-limit fetches. */
export async function isClaudeAccountFolderMismatchedAsync(
  router: Pick<ClaudeProfileRouter, 'savedAccount' | 'accountHome' | 'userHome'>,
  accountId: string,
  accounts: readonly ClaudeManagedAccount[]
): Promise<boolean> {
  const saved = router.savedAccount(accountId)
  if (!saved || saved.apiAccount) {
    return false
  }
  const stateFile = await claudeStateFileAsync(router.accountHome(accountId), router.userHome)
  const login = await readClaudeFolderLoginAsync(stateFile)
  return Boolean(login && !isClaudeFolderLoginForAccount(accounts, saved, login))
}

/** Usage reads use the same login route as account launches. */
export function claudeAccountUsagePreparation(
  router: Pick<
    ClaudeProfileRouter,
    'systemDefaultLogin' | 'systemDefaultHome' | 'accountHome' | 'savedAccount' | 'accountLogin'
  >,
  accountId: string,
  accounts: readonly ClaudeManagedAccount[]
): ClaudeRuntimeAuthPreparation {
  const systemResult = (): ClaudeRuntimeAuthPreparation => ({
    // Setting CLAUDE_CONFIG_DIR for System default changes its Keychain identity.
    configDir: router.systemDefaultHome(),
    envPatch: {},
    provenance: 'system'
  })
  if (accountId === HOST_SYSTEM_DEFAULT_USAGE_IDS.claude) {
    return systemResult()
  }
  const saved = router.savedAccount(accountId)
  const login = saved?.apiAccount ? null : router.accountLogin(accountId)
  if (!login) {
    const systemDefault = saved && !saved.apiAccount ? router.systemDefaultLogin() : null
    if (saved && systemDefault && isSameClaudeLogin(saved, systemDefault)) {
      return systemResult()
    }
  }
  const home = router.accountHome(accountId)
  if (saved && login && !isClaudeFolderLoginForAccount(accounts, saved, login)) {
    return {
      configDir: home,
      envPatch: {},
      provenance: 'profile:unavailable',
      usageError: CLAUDE_ACCOUNT_NEEDS_SIGN_IN_MESSAGE
    }
  }
  return {
    configDir: home,
    envPatch: { CLAUDE_CONFIG_DIR: home },
    ...claudeProfileUsage(router, accountId)
  }
}
