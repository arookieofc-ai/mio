import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AgentSessionAccountSelection } from '../../../../../../../shared/agent-session/options/protocol/agent-session-execution-options'
import {
  AGENT_SESSION_CREATE_ACCOUNT_SELECTION_RUNTIME_CAPABILITY,
  AGENT_SESSION_SEND_ACCOUNT_SELECTION_RUNTIME_CAPABILITY
} from '../../../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import {
  buildNativeChatAccountChoices,
  type NativeChatAccountChoice,
  type NativeChatAccountProvider
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-account-choice'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { useProviderAccountList } from '@/components/status-bar/accounts/use-provider-account-list'
import {
  emptyClaudeAccountsState,
  emptyCodexAccountsState
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  getNativeChatAccountSelection,
  setNativeChatAccountSelection,
  subscribeToNativeChatAccountSelection
} from './native-chat-account-selection-store'
import { getClaudeAccountOrganizationLabel } from '@/lib/provider-accounts/claude-account-label'
import { useTranslate } from '@/i18n/use-translate'
import type { StructuredAgentSessionLaunchView } from '../../../host-access/use-native-chat-provisional-launch'
import {
  getStructuredAgentSessionLaunchAccount,
  setStructuredAgentSessionLaunchAccount
} from '@/lib/agent-session/launch/structured-agent-session-launch-options'

const EMPTY_CLAUDE_ACCOUNTS = emptyClaudeAccountsState()
const EMPTY_CODEX_ACCOUNTS = emptyCodexAccountsState()

export type NativeChatAccountPickerState = {
  choices: readonly NativeChatAccountChoice[]
  selection: AgentSessionAccountSelection | undefined
  setSelection: (selection: AgentSessionAccountSelection | undefined) => void
  supported: boolean
}

/** Per-chat saved account choice; absent for agents and hosts without the account contract. */
export function useNativeChatAccountPicker(args: {
  sessionId: string
  target: RuntimeClientTarget
  agent: string
  /** A new chat needs create support until the chat exists; afterwards only send support. */
  creating: boolean
  sessionAccount?: AgentSessionAccountSelection
  enabled: boolean
  /** The provisional launch, whose pre-create choice lives in launch state. */
  launch?: StructuredAgentSessionLaunchView
}): NativeChatAccountPickerState | undefined {
  const { sessionId, target, agent, creating, enabled, launch } = args
  const t = useTranslate()
  const sendSupported =
    useStructuredAgentSessionHostCapabilityState(
      target,
      AGENT_SESSION_SEND_ACCOUNT_SELECTION_RUNTIME_CAPABILITY
    ) === 'supported'
  const createSupported =
    useStructuredAgentSessionHostCapabilityState(
      target,
      AGENT_SESSION_CREATE_ACCOUNT_SELECTION_RUNTIME_CAPABILITY
    ) === 'supported'
  const provider: NativeChatAccountProvider | undefined =
    agent === 'claude' ? 'claude' : agent === 'codex' ? 'codex' : undefined
  const supported =
    enabled && provider !== undefined && sendSupported && (!creating || createSupported)
  const claudeAccounts = useProviderAccountList(
    'claude',
    target,
    sessionId,
    EMPTY_CLAUDE_ACCOUNTS,
    supported && provider === 'claude'
  ).accounts
  const codexAccounts = useProviderAccountList(
    'codex',
    target,
    sessionId,
    EMPTY_CODEX_ACCOUNTS,
    supported && provider === 'codex'
  ).accounts
  const storedSelection = useSyncExternalStore(
    useCallback(
      (listener) => subscribeToNativeChatAccountSelection({ sessionId, target, agent }, listener),
      [agent, sessionId, target]
    ),
    () => (supported ? getNativeChatAccountSelection({ sessionId, target, agent }) : undefined),
    () => undefined
  )
  const selection =
    creating && launch !== undefined
      ? (getStructuredAgentSessionLaunchAccount({ sessionId, target, agent }) ?? storedSelection)
      : (storedSelection ?? (creating ? undefined : args.sessionAccount))
  const setSelection = useCallback(
    (next: AgentSessionAccountSelection | undefined) => {
      const scope = { sessionId, target, agent }
      if (creating && launch && !setStructuredAgentSessionLaunchAccount(scope, next)) {
        return
      }
      setNativeChatAccountSelection(scope, next)
    },
    [agent, creating, launch, sessionId, target]
  )
  const hostDefaultLabel =
    !creating && args.sessionAccount
      ? t('components.native-chat.composer.accountKeepCurrent', 'Keep chat account')
      : t('components.native-chat.composer.accountHostDefault', 'Host default')
  const systemDefaultLabel = t('accounts.claude.systemDefault', 'System default')
  const signedOutLabel = t('accounts.claude.signInRequired', 'Sign in again to use this account')
  const unavailableLabel = t(
    'components.native-chat.composer.accountUnavailable',
    'Account unavailable'
  )
  return useMemo(() => {
    if (!supported || !enabled || !provider) {
      return undefined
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
            state: claudeAccounts,
            organizationLabel: (account) => getClaudeAccountOrganizationLabel(account),
            mismatchedLabel: (email) =>
              t('accounts.claude.signedInAsOtherShort', 'Signed in as {{value0}} instead', {
                value0: email
              })
          })
        : buildNativeChatAccountChoices({
            ...common,
            provider,
            state: codexAccounts
          })
    return { choices: state.choices, selection: state.selection, setSelection, supported }
  }, [
    claudeAccounts,
    codexAccounts,
    hostDefaultLabel,
    provider,
    selection,
    setSelection,
    signedOutLabel,
    supported,
    systemDefaultLabel,
    t,
    unavailableLabel,
    enabled
  ])
}
