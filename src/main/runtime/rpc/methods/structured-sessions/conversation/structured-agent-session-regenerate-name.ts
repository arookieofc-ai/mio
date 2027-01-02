// Accept rename retries now; status stream reports the resulting name or failure.

import { workspaceMethod } from '../../method-by-permission'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'
import { OptionsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-continue-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'

export const STRUCTURED_AGENT_SESSION_REGENERATE_NAME_METHODS = [
  workspaceMethod('agentSession.regenerateName', OptionsParams, async (params, ctx) => {
    const host = await requireInstalledStructuredHost(ctx, params.sessionId)
    return { accepted: host.regenerateConversationName(params.sessionId) }
  })
]
