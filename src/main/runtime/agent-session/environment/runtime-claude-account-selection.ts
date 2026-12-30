import type { ClaudeAccountSwitchRunningSessions } from '../../../../shared/agent-accounts/claude/claude-account-switch-settings'
import type {
  ClaudeAccountSelectedHandler,
  ClaudeAccountSelectResult,
  HostAccountPickCause
} from '../../../../shared/agent-accounts/managed-account-types'
import type { OpenCodeProviderSave } from '../../../../shared/rpc-contract/accounts/accounts-params'
import {
  getClaudeSelectionTargetForAccount,
  getSelectedClaudeAccountIdInState,
  type ClaudeAccountSelectionTarget
} from '../../../claude-accounts/selection/runtime-selection'
import type { ClaudeAccountService } from '../../../claude-accounts/service'

export type ClaudeSelectionOptions = {
  target?: ClaudeAccountSelectionTarget
  movesRunningSessions?: true
  runningSessions?: ClaudeAccountSwitchRunningSessions
  answersAsk?: true
  answersAskId?: string
  by?: HostAccountPickCause
}

/** Only activating an account can move running sessions. */
export async function selectRuntimeClaudeAccount(
  accounts: ClaudeAccountService,
  onSelected: ClaudeAccountSelectedHandler,
  request: ClaudeSelectionOptions &
    ({ accountId: string | null } | { settings: OpenCodeProviderSave })
): Promise<ClaudeAccountSelectResult> {
  const apply = () => {
    if ('settings' in request) {
      return accounts.saveApiProvider(request.settings, request.target)
    }
    return request.target
      ? accounts.selectAccountForTarget(request.accountId, request.target, request.by)
      : accounts.selectAccount(request.accountId, request.by)
  }
  if (
    request.movesRunningSessions ||
    ('settings' in request &&
      ('accountId' in request.settings || request.settings.preserveSelection))
  ) {
    return apply()
  }
  const before = accounts.listAccounts()
  // An answer to Ask selects nothing, so it can never undo a later switch.
  const after = request.answersAsk ? before : await apply()
  const accountId =
    'accountId' in request
      ? request.accountId
      : getSelectedClaudeAccountIdInState(after, request.target ?? { runtime: 'host' })
  const account = before.accounts.find((candidate) => candidate.id === accountId)
  const target: ClaudeAccountSelectionTarget = account
    ? getClaudeSelectionTargetForAccount(account)
    : (request.target ?? { runtime: 'host' })
  const runningSessions = await onSelected({
    target,
    before: { state: before, accountId: getSelectedClaudeAccountIdInState(before, target) },
    after: { state: after, accountId: getSelectedClaudeAccountIdInState(after, target) },
    ...(request.runningSessions ? { runningSessions: request.runningSessions } : {}),
    ...(request.answersAsk ? { answersAskFor: accountId } : {}),
    ...(request.answersAsk && request.answersAskId ? { answersAskId: request.answersAskId } : {})
  })
  return runningSessions ? { ...after, runningSessions } : after
}
