import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../agent-accounts/managed-account-types'
import { getManagedAccountInlineLabel } from '../../../agent-accounts/managed-account-display-names'
import {
  getCodexAccountDisplayDetail,
  getCodexAccountDisplayLabel
} from '../../../agent-accounts/codex-account-display-label'
import { claudeAccountIdentityKey } from '../../../claude-account-identity'
import {
  canonicalAgentSessionAccountId,
  canonicalAgentSessionAccountSelection,
  type AgentSessionAccountSelection
} from '../../../agent-session/options/protocol/agent-session-execution-options'

export type NativeChatAccountProvider = 'claude' | 'codex'

export type NativeChatAccountChoiceDisabledReason =
  | 'signed-out'
  | 'mismatched-login'
  | 'unavailable'

export type NativeChatAccountChoice = {
  /** Omitted keeps the host's legacy route; `null` selects System default explicitly. */
  selection: AgentSessionAccountSelection | undefined
  accountId: string | null
  label: string
  detail?: string
  disabledReason?: NativeChatAccountChoiceDisabledReason
  hostDefault?: true
  systemDefault?: true
}

export type NativeChatAccountChoiceState = {
  choices: readonly NativeChatAccountChoice[]
  selection?: AgentSessionAccountSelection
}

export const UNSET_NATIVE_CHAT_ACCOUNT_CHOICE = '\u0000host-default'

type NativeChatAccountChoiceArgs = {
  selection?: AgentSessionAccountSelection
  supported: boolean
  hostDefaultLabel: string
  systemDefaultLabel: string
  signedOutLabel: string
  unavailableLabel: string
}

type ClaudeAccountChoiceArgs = NativeChatAccountChoiceArgs & {
  provider: 'claude'
  state: Pick<ClaudeRateLimitAccountsState, 'accounts'> | null
  organizationLabel?: (account: {
    organizationName?: string | null
    organizationUuid?: string | null
  }) => string | null
  mismatchedLabel?: (email: string) => string
}

type CodexAccountChoiceArgs = NativeChatAccountChoiceArgs & {
  provider: 'codex'
  state: Pick<CodexRateLimitAccountsState, 'accounts'> | null
}

/**
 * Host-local account choices for one chat. An omitted selection keeps the host's
 * existing route; choosing System default explicitly sends `{ accountId: null }`.
 */
export function buildNativeChatAccountChoices(
  args: ClaudeAccountChoiceArgs | CodexAccountChoiceArgs
): NativeChatAccountChoiceState {
  const selection = canonicalAgentSessionAccountSelection(args.selection)
  if (!args.supported || !args.state) {
    return { choices: [], ...(selection ? { selection } : {}) }
  }
  const choices: NativeChatAccountChoice[] = [
    {
      selection: undefined,
      accountId: null,
      label: args.hostDefaultLabel,
      hostDefault: true
    },
    {
      selection: { accountId: null },
      accountId: null,
      label: args.systemDefaultLabel,
      systemDefault: true
    }
  ]
  if (args.provider === 'claude') {
    const identities = new Map<
      string,
      Extract<ClaudeRateLimitAccountsState['accounts'][number], { id: string }>
    >()
    for (const account of args.state.accounts) {
      if ((account.managedAuthRuntime ?? 'host') !== 'host' || account.apiAccount) {
        continue
      }
      const key = claudeAccountIdentityKey(account) ?? `record:${account.id}`
      const current = identities.get(key)
      if (
        !current ||
        Number(!!account.runsOnSystemDefault) < Number(!!current.runsOnSystemDefault) ||
        (!!account.runsOnSystemDefault === !!current.runsOnSystemDefault &&
          account.updatedAt > current.updatedAt)
      ) {
        identities.set(key, account)
      }
    }
    for (const account of [...identities.values()].sort(
      (left, right) =>
        (left.displayName ?? left.email).localeCompare(right.displayName ?? right.email) ||
        left.id.localeCompare(right.id)
    )) {
      const accountId = canonicalAgentSessionAccountId(account.id)
      if (account.runsOnSystemDefault || accountId === undefined) {
        continue
      }
      const organization = args.organizationLabel?.(account)
      const disabledReason: NativeChatAccountChoiceDisabledReason | undefined =
        account.mismatchedLogin
          ? 'mismatched-login'
          : account.needsSignIn
            ? 'signed-out'
            : undefined
      choices.push({
        selection: { accountId },
        accountId,
        label: getManagedAccountInlineLabel(account),
        ...(account.mismatchedLogin
          ? {
              detail: args.mismatchedLabel
                ? args.mismatchedLabel(account.mismatchedLogin.email)
                : account.mismatchedLogin.email
            }
          : account.needsSignIn
            ? { detail: args.signedOutLabel }
            : organization
              ? { detail: organization }
              : {}),
        ...(disabledReason ? { disabledReason } : {})
      })
    }
  } else {
    const hostAccounts = args.state.accounts.filter(
      (account) => (account.managedHomeRuntime ?? 'host') === 'host' && !account.apiAccount
    )
    for (const account of [...hostAccounts].sort((left, right) =>
      getCodexAccountDisplayLabel(left, hostAccounts).localeCompare(
        getCodexAccountDisplayLabel(right, hostAccounts)
      )
    )) {
      const accountId = canonicalAgentSessionAccountId(account.id)
      if (accountId === undefined) {
        continue
      }
      const detail = getCodexAccountDisplayDetail(account, hostAccounts)
      choices.push({
        selection: { accountId },
        accountId,
        label: getCodexAccountDisplayLabel(account, hostAccounts),
        ...(detail ? { detail } : {})
      })
    }
  }
  const selectedAccountId = selection?.accountId
  if (
    selectedAccountId !== undefined &&
    selectedAccountId !== null &&
    !choices.some((choice) => choice.accountId === selectedAccountId && !choice.disabledReason)
  ) {
    choices.push({
      selection: { accountId: selectedAccountId },
      accountId: selectedAccountId,
      label: args.unavailableLabel,
      detail: args.unavailableLabel,
      disabledReason: 'unavailable'
    })
  }
  return {
    choices,
    ...(selection ? { selection } : {})
  }
}

export function nativeChatAccountChoiceValue(
  selection: AgentSessionAccountSelection | undefined
): string {
  return selection === undefined
    ? UNSET_NATIVE_CHAT_ACCOUNT_CHOICE
    : selection.accountId === null
      ? ''
      : selection.accountId
}

export function nativeChatAccountSelectionForChoice(
  value: string
): AgentSessionAccountSelection | undefined {
  return value === UNSET_NATIVE_CHAT_ACCOUNT_CHOICE
    ? undefined
    : value === ''
      ? { accountId: null }
      : canonicalAgentSessionAccountId(value) === undefined
        ? undefined
        : { accountId: value }
}
