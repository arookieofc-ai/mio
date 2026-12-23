import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { useMobileAccountsSnapshot } from '../../../accounts/use-mobile-accounts-snapshot'
import type { ClaudeAccountSummary, CodexAccountSummary } from '../../../accounts/accounts-snapshot'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import type { AgentSessionAccountSelection } from '../../../../../src/shared/agent-session/options/protocol/agent-session-execution-options'
import type {
  ClaudeManagedAccountSummary,
  CodexManagedAccountSummary
} from '../../../../../src/shared/agent-accounts/managed-account-types'
import { buildNativeChatAccountChoices } from '../../../../../src/shared/native-chat/input/session-options/native-chat-account-choice'
import type { NativeChatAccountChoice } from '../../../../../src/shared/native-chat/input/session-options/native-chat-account-choice'
import type { MobileStructuredAgentSessionArgs } from '../agent-session/mobile-structured-agent-session-contract'
import {
  getMobileNativeChatAccountSelection,
  setMobileNativeChatAccountSelection,
  subscribeToMobileNativeChatAccountSelection
} from '../agent-session/mobile-native-chat-account-selection-store'

export type MobileStructuredAccountPicker = {
  choices: readonly NativeChatAccountChoice[]
  selection: AgentSessionAccountSelection | undefined
  setSelection: (selection: AgentSessionAccountSelection | undefined) => void
}

function toClaudeAccount(account: ClaudeAccountSummary): ClaudeManagedAccountSummary {
  return {
    id: account.id,
    email: account.email,
    ...(account.displayName !== undefined ? { displayName: account.displayName } : {}),
    ...(account.managedAuthRuntime !== undefined
      ? { managedAuthRuntime: account.managedAuthRuntime }
      : {}),
    ...(account.wslDistro !== undefined ? { wslDistro: account.wslDistro } : {}),
    ...(account.apiAccount === true ? { apiAccount: true as const } : {}),
    authMethod: account.authMethod ?? 'unknown',
    ...(account.organizationUuid !== undefined
      ? { organizationUuid: account.organizationUuid }
      : {}),
    ...(account.organizationName !== undefined
      ? { organizationName: account.organizationName }
      : {}),
    createdAt: account.createdAt ?? 0,
    updatedAt: account.updatedAt ?? 0,
    lastAuthenticatedAt: account.lastAuthenticatedAt ?? 0,
    ...(account.needsSignIn === true ? { needsSignIn: true as const } : {})
  }
}

function toCodexAccount(account: CodexAccountSummary): CodexManagedAccountSummary {
  return {
    id: account.id,
    email: account.email,
    ...(account.displayName !== undefined ? { displayName: account.displayName } : {}),
    ...(account.managedHomeRuntime !== undefined
      ? { managedHomeRuntime: account.managedHomeRuntime }
      : {}),
    ...(account.wslDistro !== undefined ? { wslDistro: account.wslDistro } : {}),
    ...(account.apiAccount === true ? { apiAccount: true as const } : {}),
    ...(account.providerAccountId !== undefined
      ? { providerAccountId: account.providerAccountId }
      : {}),
    ...(account.workspaceLabel !== undefined ? { workspaceLabel: account.workspaceLabel } : {}),
    ...(account.workspaceAccountId !== undefined
      ? { workspaceAccountId: account.workspaceAccountId }
      : {}),
    createdAt: account.createdAt ?? 0,
    updatedAt: account.updatedAt,
    lastAuthenticatedAt: account.lastAuthenticatedAt ?? 0
  }
}

/** Per-chat saved account choice for this chat's provider; null on hosts without the account contract. */
export function useMobileStructuredAccountPicker(
  session: Pick<
    MobileStructuredAgentSessionArgs,
    'client' | 'hostId' | 'sessionId' | 'hostSupport' | 'enabled' | 'connected' | 'agent'
  >,
  sessionKey: string,
  sessionAccount?: AgentSessionAccountSelection
): MobileStructuredAccountPicker | null {
  const t = useMobileTranslation()
  const provider =
    session.agent === 'claude' ? 'claude' : session.agent === 'codex' ? 'codex' : undefined
  const supported =
    session.enabled === true &&
    session.sessionId !== null &&
    session.hostId !== undefined &&
    provider !== undefined &&
    session.hostSupport?.sendAccount === true
  const { snapshot } = useMobileAccountsSnapshot({
    hostId: supported ? (session.hostId ?? '') : '',
    client: supported ? session.client : null,
    connState: session.connected ? 'connected' : 'disconnected',
    lastConnectedAt: session.client?.getLastConnectedAt() ?? null
  })
  const storedSelection = useSyncExternalStore(
    useCallback(
      (listener) => subscribeToMobileNativeChatAccountSelection(sessionKey, listener),
      [sessionKey]
    ),
    () => getMobileNativeChatAccountSelection(sessionKey),
    () => undefined
  )
  const selection = storedSelection ?? sessionAccount
  const setSelection = useCallback(
    (next: AgentSessionAccountSelection | undefined) => {
      setMobileNativeChatAccountSelection(sessionKey, next)
    },
    [sessionKey]
  )
  const hostDefaultLabel = sessionAccount
    ? t('components.native-chat.composer.accountKeepCurrent', 'Keep chat account')
    : t('components.native-chat.composer.accountHostDefault', 'Host default')
  const systemDefaultLabel = t('accounts.claude.systemDefault', 'System default')
  const signedOutLabel = t('accounts.claude.signInRequired', 'Sign in again to use this account')
  const unavailableLabel = t(
    'components.native-chat.composer.accountUnavailable',
    'Account unavailable'
  )
  return useMemo(() => {
    if (!supported || provider === undefined) {
      return null
    }
    const common = {
      selection,
      supported,
      hostDefaultLabel,
      systemDefaultLabel,
      signedOutLabel,
      unavailableLabel
    }
    const state =
      provider === 'claude'
        ? buildNativeChatAccountChoices({
            ...common,
            provider,
            state: { accounts: (snapshot?.claude.accounts ?? []).map(toClaudeAccount) },
            organizationLabel: (account) => account.organizationName?.trim() || null
          })
        : buildNativeChatAccountChoices({
            ...common,
            provider,
            state: { accounts: (snapshot?.codex.accounts ?? []).map(toCodexAccount) }
          })
    return { choices: state.choices, selection: state.selection, setSelection }
  }, [
    hostDefaultLabel,
    provider,
    selection,
    setSelection,
    signedOutLabel,
    snapshot?.claude.accounts,
    snapshot?.codex.accounts,
    supported,
    systemDefaultLabel,
    unavailableLabel
  ])
}
