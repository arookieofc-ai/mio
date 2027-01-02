import { workspaceMethod } from '../../method-by-permission'
import { clientReadsOptionsWithoutModel } from '../structured-agent-session-policy'
import {
  requireStructuredSessionHost as requireSessionHost,
  structuredCallerFor as callerFor
} from '../creation/structured-agent-session-gate'
import {
  RespondParams,
  SetOptionParams
} from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-continue-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'
import { RespondToQuestionParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-question-params'

export const STRUCTURED_AGENT_SESSION_PROMPT_RESPONSE_METHODS = [
  workspaceMethod('agentSession.respondToApproval', RespondParams, async (params, ctx) =>
    requireSessionHost(ctx, params.envelope.sessionId).respondToPrompt(callerFor(ctx), {
      ...params,
      kind: 'approval'
    })
  ),
  workspaceMethod('agentSession.respondToQuestion', RespondToQuestionParams, async (params, ctx) =>
    requireSessionHost(ctx, params.envelope.sessionId).respondToPrompt(callerFor(ctx), {
      ...params,
      kind: 'question'
    })
  ),
  workspaceMethod('agentSession.setOption', SetOptionParams, async (params, ctx) =>
    requireSessionHost(ctx, params.envelope.sessionId).setOption(
      { ...callerFor(ctx), readsOptionsWithoutModel: clientReadsOptionsWithoutModel(ctx) },
      params
    )
  )
]
