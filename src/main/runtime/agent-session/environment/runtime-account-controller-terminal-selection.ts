import type { CodexRateLimitAccountsState } from '../../../../shared/agent-accounts/managed-account-types'
import type { RuntimeAccountServices } from './runtime-account-snapshots'

export function getCodexTerminalSwitchAccounts(
  services: RuntimeAccountServices
): Promise<CodexRateLimitAccountsState> {
  return services.codexAccounts.terminalSwitchAccounts()
}

export function selectRuntimeAccountForTerminal(
  services: RuntimeAccountServices,
  provider: 'claude' | 'codex',
  accountId: string,
  current: () => boolean
): Promise<void> {
  const accounts = provider === 'claude' ? services.claudeAccounts : services.codexAccounts
  return accounts.selectForTerminal(accountId, current)
}
