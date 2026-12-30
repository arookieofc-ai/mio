import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  isApiProfile,
  isProviderApiAccount,
  managedDataAccountProviders,
  type ClaudeManagedAccountSummary,
  type ClaudeRateLimitAccountsState,
  type CodexRateLimitAccountsState,
  type ManagedDataAccountProvider,
  type ManagedDataRoster,
  type ClaudeMismatchedFolderLogin,
  type ManagedDataAccountsState
} from '../../shared/agent-accounts/managed-account-types'
import { getManagedAccountInlineLabel } from '../../shared/agent-accounts/managed-account-display-names'

import { TUI_AGENT_DISPLAY_NAMES } from '../../shared/agent-launch/catalog/tui-agent-display-names'

export type AccountsListSnapshot = ManagedDataRoster & {
  claude: ClaudeRateLimitAccountsState
  codex: CodexRateLimitAccountsState
  antigravity?: AntigravityAccountState
}

export function dataAccountLabel(provider: ManagedDataAccountProvider): string {
  return provider === 'gemini' ? 'Gemini CLI' : TUI_AGENT_DISPLAY_NAMES[provider]
}

export function formatAccountList(snapshot: AccountsListSnapshot): string {
  return [
    formatAccountsBlock('Claude', snapshot.claude),
    formatAccountsBlock('Codex', snapshot.codex),
    ...managedDataAccountProviders.flatMap((provider) => {
      const state = snapshot[provider]
      return state ? [formatDataAccounts(dataAccountLabel(provider), state)] : []
    }),
    ...(snapshot.antigravity ? [formatAntigravityAccounts(snapshot.antigravity)] : [])
  ].join('\n\n')
}

type AccountsBlock = {
  accounts: readonly {
    id: string
    email: string
    displayName?: string
    apiAccount?: true
    authMethod?: ClaudeManagedAccountSummary['authMethod']
    needsSignIn?: true
    mismatchedLogin?: ClaudeMismatchedFolderLogin
  }[]
  activeAccountId: string | null
  activeAccountIdsByRuntime?: {
    host: string | null
    wsl: Record<string, string | null>
  }
}

export function formatDataAccounts(label: string, state: ManagedDataAccountsState): string {
  const system = `  system  System default${state.activeAccountId === null ? ' (active)' : ''}`
  if (state.accounts.length === 0) {
    return `No managed ${label} accounts.\n${system}`
  }
  const lines = state.accounts.map((account) => {
    const api = isApiProfile(account) ? ' (API)' : ''
    const active = account.id === state.activeAccountId ? ' (active)' : ''
    const signInHint = account.needsSignIn ? ' (sign in again)' : ''
    return `  ${account.id}  ${account.label}${api}${active}${signInHint}`
  })
  return `Managed ${label} accounts (${state.accounts.length}):\n${system}\n${lines.join('\n')}`
}

export function formatAccountsBlock(label: string, block: AccountsBlock): string {
  const hostAccountId = block.activeAccountIdsByRuntime?.host ?? block.activeAccountId
  const system = `  system  System default${hostAccountId === null ? ' (active)' : ''}`
  if (block.accounts.length === 0) {
    return `No managed ${label} accounts.\n${system}`
  }
  const activeAccountIds = new Set([
    block.activeAccountId,
    block.activeAccountIdsByRuntime?.host,
    ...Object.values(block.activeAccountIdsByRuntime?.wsl ?? {})
  ])
  // Why the id: `mio account select --account` needs it when one email signs into several orgs.
  const lines = block.accounts.map((account) => {
    const api = isProviderApiAccount(account) ? ' (API)' : ''
    const mismatched = account.mismatchedLogin
      ? formatMismatchedLogin(account.mismatchedLogin)
      : null
    const signInHint = mismatched
      ? ` (signed in as ${mismatched} instead; sign in again in Mio Settings > AI Provider Accounts)`
      : account.needsSignIn
        ? ' (sign in again in Mio Settings > AI Provider Accounts)'
        : ''
    return `  ${account.id}  ${getManagedAccountInlineLabel(account)}${api}${
      activeAccountIds.has(account.id) ? ' (active)' : ''
    }${signInHint}`
  })
  return `Managed ${label} accounts (${block.accounts.length}):\n${system}\n${lines.join('\n')}`
}

function formatMismatchedLogin(login: ClaudeMismatchedFolderLogin): string {
  const organization =
    login.organizationName?.trim() ||
    (login.organizationUuid?.trim()
      ? `Organization ···${login.organizationUuid.trim().slice(-4)}`
      : '')
  return organization ? `${login.email} (${organization})` : login.email
}

/** Antigravity has no system default: one saved account always owns the native login. */
export function formatAntigravityAccounts(state: AntigravityAccountState): string {
  if (state.accounts.length === 0) {
    return 'No managed Antigravity accounts.'
  }
  return `Managed Antigravity accounts (${state.accounts.length}):\n${state.accounts
    .map(
      (account) =>
        `  ${account.id}  ${account.email ?? account.subject ?? account.id}${
          account.id === state.activeAccountId ? ' (active)' : ''
        }${
          // An agy still running on another account can hold the login between launches.
          account.id === state.selectedAccountId && account.id !== state.activeAccountId
            ? ' (selected)'
            : ''
        }`
    )
    .join('\n')}`
}
