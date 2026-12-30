import { refreshUsageLimitAccountSwitch } from '@/lib/provider-accounts/usage-limit-account-switch'
import { useAppStore } from '@/store/index'
import type {
  ClaudeAccountSelectResult,
  CodexRateLimitAccountsState
} from '../../../../../shared/agent-accounts/managed-account-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { requireWslAccountDistro } from '@/lib/provider-accounts/account-runtime-label'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { readClaudeRunningSessionsPolicy } from '@/lib/provider-accounts/claude-account-switch-sessions'
import { REMOTE_ACCOUNT_MUTATION_TIMEOUT_MS } from './runtime-provider-accounts-client'

export type ProviderAccountSelection = {
  accountId: string | null
  runtime: 'host' | 'wsl'
  wslDistro?: string | null
}

function resolvedSelection(selection: ProviderAccountSelection): ProviderAccountSelection {
  return selection.runtime === 'wsl'
    ? { ...selection, wslDistro: requireWslAccountDistro(selection.wslDistro) }
    : selection
}

export async function selectClaudeProviderAccount(
  target: RuntimeClientTarget,
  requested: ProviderAccountSelection
): Promise<ClaudeAccountSelectResult> {
  const selection = resolvedSelection(requested)
  if (target.kind === 'environment') {
    const runningSessions = readClaudeRunningSessionsPolicy()
    // A concrete ID already names its lane on older servers. Never send a bare null for WSL.
    if (selection.runtime === 'wsl' && selection.accountId === null) {
      return callRuntimeRpc<ClaudeAccountSelectResult>(
        target,
        'accounts.selectClaudeForTarget',
        {
          accountId: null,
          target: { runtime: 'wsl', wslDistro: selection.wslDistro },
          runningSessions
        },
        { timeoutMs: REMOTE_ACCOUNT_MUTATION_TIMEOUT_MS }
      )
    }
    return callRuntimeRpc<ClaudeAccountSelectResult>(
      target,
      'accounts.selectClaude',
      // Why the policy: the server's own setting is not the one this app's Settings edits.
      { accountId: selection.accountId, runningSessions },
      { timeoutMs: REMOTE_ACCOUNT_MUTATION_TIMEOUT_MS }
    )
  }
  if (selection.runtime === 'wsl') {
    return window.api.claudeAccounts.select(selection)
  }
  const settings = useAppStore.getState().settings
  const previousAccountId =
    settings?.activeClaudeManagedAccountIdsByRuntime?.host ??
    settings?.activeClaudeManagedAccountId ??
    null
  const result = await window.api.claudeAccounts.select(selection)
  const nextAccountId = result.activeAccountIdsByRuntime?.host ?? result.activeAccountId ?? null
  if (previousAccountId !== nextAccountId) {
    void refreshUsageLimitAccountSwitch(
      'claude',
      settings?.manualAccountSwitchAt?.claude ?? 0,
      previousAccountId,
      nextAccountId
    )
  }
  return result
}

export async function selectCodexProviderAccount(
  target: RuntimeClientTarget,
  requested: ProviderAccountSelection
): Promise<CodexRateLimitAccountsState> {
  const selection = resolvedSelection(requested)
  if (target.kind === 'environment') {
    // Plain selectCodex has no target, so a null ID would clear the host slot instead of the WSL lane.
    // Concrete IDs stay on it: the host derives their lane, and older hosts lack the targeted RPC.
    if (selection.runtime === 'wsl' && selection.accountId === null) {
      return callRuntimeRpc<CodexRateLimitAccountsState>(
        target,
        'accounts.selectCodexForTarget',
        {
          accountId: selection.accountId,
          target: { runtime: 'wsl', wslDistro: selection.wslDistro }
        },
        { timeoutMs: REMOTE_ACCOUNT_MUTATION_TIMEOUT_MS }
      )
    }
    return callRuntimeRpc<CodexRateLimitAccountsState>(
      target,
      'accounts.selectCodex',
      { accountId: selection.accountId },
      { timeoutMs: REMOTE_ACCOUNT_MUTATION_TIMEOUT_MS }
    )
  }
  if (selection.runtime === 'wsl') {
    return window.api.codexAccounts.select(selection)
  }
  const settings = useAppStore.getState().settings
  const previousAccountId =
    settings?.activeCodexManagedAccountIdsByRuntime?.host ??
    settings?.activeCodexManagedAccountId ??
    null
  const result = await window.api.codexAccounts.select(selection)
  const nextAccountId = result.activeAccountIdsByRuntime?.host ?? result.activeAccountId ?? null
  if (previousAccountId !== nextAccountId) {
    void refreshUsageLimitAccountSwitch(
      'codex',
      settings?.manualAccountSwitchAt?.codex ?? 0,
      previousAccountId,
      nextAccountId
    )
  }
  return result
}
