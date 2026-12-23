import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store/index'
import { getCodexAccountDisplayLabel } from '../../../../shared/agent-accounts/codex-account-display-label'
import {
  getManagedAccountDisplayName,
  getManagedAccountInlineLabel
} from '../../../../shared/agent-accounts/managed-account-display-names'
import { toClaudeManagedAccountSummary } from '../../../../shared/agent-accounts/claude/claude-managed-account-summary'
import {
  createAccountSwitchPromptStore,
  type AccountSwitchContinuation,
  type UsageLimitPromptMeta
} from './account-switch-prompt'
import type { AccountSwitchPrompt } from './account-switch-prompt'
import { antigravityAccountLabel } from './antigravity-account-switch-sessions'
import { getClaudeAccountLabel } from './claude-account-label'

type Provider = UsageLimitPromptMeta['provider']
type ListResult = { switchedAt: number; chats: AccountSwitchContinuation[] }
const owner = { kind: 'local' } as const

const store = createAccountSwitchPromptStore<AccountSwitchPrompt>()
export const getUsageLimitSwitchPrompt = store.get
export const subscribeUsageLimitSwitchPrompt = store.subscribe

let generation = 0
const lastShown = new Map<Provider, number>()

function settingsNow() {
  return useAppStore.getState().settings
}

function hostAccountLabel(
  provider: Provider,
  accountId: string | null,
  emails: Readonly<Record<string, string>>
): string {
  const settings = settingsNow()
  if (provider === 'claude') {
    const accounts = (settings?.claudeManagedAccounts ?? []).map((account) =>
      toClaudeManagedAccountSummary(account, settings?.managedAccountDisplayNames)
    )
    return getClaudeAccountLabel({ accounts }, accountId)
  }
  if (provider === 'codex') {
    if (accountId === null) {
      return translate('accounts.codex.systemDefault', 'System default')
    }
    const accounts = settings?.codexManagedAccounts ?? []
    const account = accounts.find((entry) => entry.id === accountId)
    if (!account) {
      return translate('accounts.codex.unnamedAccount', 'Codex account')
    }
    const displayName = getManagedAccountDisplayName(
      settings?.managedAccountDisplayNames,
      'codex',
      account.id
    )
    return getCodexAccountDisplayLabel(
      { ...account, ...(displayName ? { displayName } : {}) },
      accounts
    )
  }
  return antigravityAccountLabel(accountId, emails)
}

function namedLabel(
  provider: Provider,
  accountId: string | null,
  emails: Readonly<Record<string, string>>
): string {
  const settings = settingsNow()
  if (provider === 'claude' && accountId) {
    const account = settings?.claudeManagedAccounts?.find((entry) => entry.id === accountId)
    if (account) {
      const displayName = getManagedAccountDisplayName(
        settings?.managedAccountDisplayNames,
        'claude',
        account.id
      )
      return getManagedAccountInlineLabel({ ...account, ...(displayName ? { displayName } : {}) })
    }
  }
  return hostAccountLabel(provider, accountId, emails)
}

function isCurrent(provider: Provider, switchedAt: number): boolean {
  const settings = settingsNow()
  return (
    switchedAt > 0 &&
    settings?.manualAccountSwitchAt?.[provider] === switchedAt &&
    !(provider === 'antigravity' && settings.automaticAccountSwitching)
  )
}

function listChats(provider: Provider): Promise<ListResult> {
  return callRuntimeRpc<ListResult>(
    owner,
    'agentSession.listUsageLimitContinues',
    { provider },
    { timeoutMs: 20_000 }
  )
}

export async function refreshUsageLimitAccountSwitch(
  provider: Provider,
  previousSwitch: number,
  previousAccountId: string | null,
  nextAccountId: string | null,
  emails: Readonly<Record<string, string>> = {}
): Promise<void> {
  const request = ++generation
  if (store.get()?.usageLimit?.provider === provider) {
    store.set(null)
  }
  try {
    await useAppStore.getState().fetchSettings()
    const switchedAt = settingsNow()?.manualAccountSwitchAt?.[provider] ?? 0
    if (
      request !== generation ||
      switchedAt <= Math.max(previousSwitch, lastShown.get(provider) ?? 0) ||
      !isCurrent(provider, switchedAt)
    ) {
      return
    }
    const result = await listChats(provider)
    if (
      request !== generation ||
      !isCurrent(provider, switchedAt) ||
      result.switchedAt !== switchedAt ||
      !result.chats.some((chat) => chat.eligible)
    ) {
      return
    }
    lastShown.set(provider, switchedAt)
    store.set({
      id: request,
      usageLimit: { provider, switchedAt },
      sessions: { onAccount: [], elsewhere: [], cantMove: [] },
      previousAccountLabel: namedLabel(provider, previousAccountId, emails),
      nextAccountLabel: namedLabel(provider, nextAccountId, emails),
      continuations: result.chats
    })
  } catch (error) {
    console.warn('[usage-limit-account-switch] could not list chats:', error)
  }
}

export async function answerUsageLimitAccountSwitchPrompt(
  prompt: AccountSwitchPrompt,
  answer: 'restart' | 'keep',
  chosen: readonly AccountSwitchContinuation[] = []
): Promise<void> {
  if (store.get() !== prompt || !prompt.usageLimit) {
    return
  }
  store.set(null)
  const { provider, switchedAt } = prompt.usageLimit
  if (answer !== 'restart' || !chosen.length || !isCurrent(provider, switchedAt)) {
    return
  }
  let list: ListResult
  try {
    list = await listChats(provider)
  } catch (error) {
    console.warn('[usage-limit-account-switch] could not confirm the switch:', error)
    return
  }
  if (list.switchedAt !== switchedAt) {
    return
  }
  const eligible = new Map(
    list.chats.filter((chat) => chat.eligible).map((chat) => [chat.id, chat.cutId])
  )
  for (const { id, cutId } of chosen) {
    if (!isCurrent(provider, switchedAt)) {
      return
    }
    if (
      eligible.get(id) !== cutId ||
      !prompt.continuations?.some((chat) => chat.eligible && chat.id === id && chat.cutId === cutId)
    ) {
      continue
    }
    eligible.delete(id)
    try {
      await callRuntimeRpc(
        owner,
        'agentSession.resumeUsageLimitContinue',
        { sessionId: id, provider, switchedAt, cutId },
        { timeoutMs: 20_000 }
      )
    } catch (error) {
      console.warn('[usage-limit-account-switch] could not resume a chat:', error)
    }
  }
}
