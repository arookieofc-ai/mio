import { normalizeAgentStatusPayload } from '../../../agent-status/contracts/agent-status-types'
import { resolveProviderTurnFields, type HookNormalizer } from '../../provider-event-routing'

export const normalizeCursorEvent: HookNormalizer = function (
  state,
  eventName,
  promptText,
  paneKey,
  hookPayload
) {
  // Why: Cursor can emit final response text after `stop`; enrich the completed row, don't resurrect the agent as working.
  const previousStatus = state.lastStatusByPaneKey.get(paneKey)?.payload
  const stateName =
    eventName === 'beforeSubmitPrompt' ||
    eventName === 'sessionStart' ||
    eventName === 'preToolUse' ||
    eventName === 'postToolUse' ||
    eventName === 'postToolUseFailure' ||
    // Why: these fire on every shell/MCP invocation (pre-execution gates, not just approval); treat as working to avoid waiting-notification spam.
    eventName === 'beforeShellExecution' ||
    eventName === 'beforeMCPExecution'
      ? 'working'
      : eventName === 'afterAgentResponse'
        ? previousStatus?.state === 'done' && previousStatus.agentType === 'cursor'
          ? 'done'
          : 'working'
        : eventName === 'stop' || eventName === 'sessionEnd'
          ? 'done'
          : null

  if (!stateName) {
    return null
  }

  const interrupted =
    eventName === 'stop' &&
    typeof hookPayload.status === 'string' &&
    hookPayload.status !== 'completed'
      ? true
      : undefined

  return normalizeAgentStatusPayload({
    state: stateName,
    ...resolveProviderTurnFields('cursor', state, paneKey, eventName, promptText, hookPayload),
    agentType: 'cursor',
    interrupted
  })
}
