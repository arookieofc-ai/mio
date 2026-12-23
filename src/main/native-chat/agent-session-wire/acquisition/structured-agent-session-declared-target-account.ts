import type { AgentSessionAttachParams } from './structured-agent-session-attach'
import type { TargetAccount } from '../../../runtime/agent-session/launch/structured-agent-account-route'
import {
  pendingAccountMove,
  provenAccountId
} from '../../../runtime/agent-session/records/agent-session-account-move'
import type { StructuredAgentSessionAttachContext } from './structured-agent-session-attach-context'

/** A host-bound `options.targetAccount` wins; a params-declared account binds a target whose
 *  `current` rereads the record so a committed move superseding it, or a gone record, fences the
 *  launch instead of misproving it. */
export function boundAttachTargetAccount(
  context: StructuredAgentSessionAttachContext,
  sessionId: string,
  params: AgentSessionAttachParams,
  options: { targetAccount?: TargetAccount }
): TargetAccount | undefined {
  if (options.targetAccount !== undefined) {
    return options.targetAccount
  }
  const account = params.account
  if (account === undefined) {
    return undefined
  }
  return {
    accountId: account.accountId,
    current: () => {
      const record = context.deps.store.getRecord(sessionId)
      if (!record) {
        return false
      }
      const move = pendingAccountMove(record)
      if (move) {
        return move.accountId === account.accountId
      }
      if (record.selectedAccountId !== undefined) {
        return record.selectedAccountId === account.accountId
      }
      return record.launchedAccount === undefined || provenAccountId(record) === account.accountId
    }
  }
}
