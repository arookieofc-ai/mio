import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  canonicalAgentSessionAccountSelection,
  type AgentSessionAccountSelection
} from '../../../../../shared/agent-session/options/protocol/agent-session-execution-options'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import type { StructuredAgentSessionLaunchIntent } from './structured-agent-session-launch-intent'
import {
  getStructuredLaunchStateBySessionId,
  publishStructuredLaunchChange
} from './structured-agent-session-launch-state-store'

export type StructuredAgentSessionLaunchAccountScope = {
  sessionId: string
  target: RuntimeClientTarget
  agent: string
}

function launchAccountScopeMatches(
  intent: StructuredAgentSessionLaunchIntent,
  scope: StructuredAgentSessionLaunchAccountScope
): boolean {
  return (
    intent.agent === scope.agent &&
    getRuntimeTargetHostId(intent.target) === getRuntimeTargetHostId(scope.target)
  )
}

/** The account a composer shows before create, and which create will carry when the host takes it. */
export function getStructuredAgentSessionLaunchAccount(
  scope: StructuredAgentSessionLaunchAccountScope
): AgentSessionAccountSelection | undefined {
  const state = getStructuredLaunchStateBySessionId(scope.sessionId)
  if (!state || !launchAccountScopeMatches(state.intent, scope)) {
    return undefined
  }
  return state.intent.account
}

/** Picks before create apply to the pending create; later picks reach sends by their own capture. */
export function setStructuredAgentSessionLaunchAccount(
  scope: StructuredAgentSessionLaunchAccountScope,
  raw: AgentSessionAccountSelection | undefined
): boolean {
  const selection = canonicalAgentSessionAccountSelection(raw)
  const state = getStructuredLaunchStateBySessionId(scope.sessionId)
  if (
    !state ||
    !launchAccountScopeMatches(state.intent, scope) ||
    state.cancelled ||
    state.intent.params.forkFrom ||
    state.intent.params.resumeFrom ||
    state.visibilityUnknown ||
    (state.intent.createPrepared && state.callers.outcome !== 'failed')
  ) {
    return false
  }
  const current = state.intent.account
  if (current?.accountId === selection?.accountId) {
    return true
  }
  if (selection === undefined) {
    delete state.intent.account
  } else {
    state.intent.account = selection
  }
  publishStructuredLaunchChange(scope.sessionId)
  return true
}
