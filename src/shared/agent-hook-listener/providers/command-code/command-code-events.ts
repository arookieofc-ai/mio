import { normalizeAgentStatusPayload } from '../../../agent-status/contracts/agent-status-types'
import { resolveProviderTurnFields, type HookNormalizer } from '../../provider-event-routing'

export const normalizeCommandCodeEvent: HookNormalizer = function (
  state,
  eventName,
  promptText,
  paneKey,
  hookPayload
) {
  const stateName =
    eventName === 'PreToolUse' || eventName === 'PostToolUse'
      ? 'working'
      : eventName === 'Stop'
        ? 'done'
        : null
  if (!stateName) {
    return null
  }

  return normalizeAgentStatusPayload({
    state: stateName,
    ...resolveProviderTurnFields(
      'command-code',
      state,
      paneKey,
      eventName,
      promptText,
      hookPayload
    ),
    agentType: 'command-code'
  })
}
