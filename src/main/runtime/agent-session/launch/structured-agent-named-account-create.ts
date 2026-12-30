import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { validAccountId } from '../records/agent-session-account-move'
import type { NamedAccountAttempt } from './structured-agent-account-route'

/** A named account is host-local Claude/Codex only: malformed ids and intents that cannot
 *  honor it refuse instead of silently launching the wrong login. */
export function refuseUnsupportedNamedAccountCreate(
  input: {
    agent: string
    account?: NamedAccountAttempt
    resumeFrom?: unknown
    forkFrom?: unknown
  },
  wslDistro: string | null
): void {
  const account = input.account
  if (account === undefined) {
    return
  }
  if (!validAccountId(account.accountId)) {
    throw agentSessionRefusalError('agent_session_operation_invalid', {
      reason: 'requestMalformed'
    })
  }
  if (
    wslDistro !== null ||
    (input.agent !== 'claude' && input.agent !== 'codex') ||
    input.resumeFrom !== undefined ||
    input.forkFrom !== undefined
  ) {
    throw agentSessionRefusalError('structured_agent_session_unsupported', {
      reason: 'hostUnsupported'
    })
  }
}
