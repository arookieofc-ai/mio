// Negotiate conversation-outline.v1 for the thread's full user-message map; failures fall back to the rail's loaded messages.

import { workspaceMethod } from '../../method-by-permission'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'
import { OptionsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-continue-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'

export const STRUCTURED_AGENT_SESSION_CONVERSATION_OUTLINE_METHODS = [
  workspaceMethod('agentSession.conversationOutline', OptionsParams, async (params, ctx) =>
    (await requireInstalledStructuredHost(ctx, params.sessionId)).conversationOutline(
      params.sessionId
    )
  )
]
