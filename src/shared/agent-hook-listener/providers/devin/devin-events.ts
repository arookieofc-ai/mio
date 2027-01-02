import { normalizeAgentStatusPayload } from '../../../agent-status/contracts/agent-status-types'
import { clearPaneTurnCacheState } from '../../listener-state'
import { resolveProviderTurnFields, type HookNormalizer } from '../../provider-event-routing'

// Why: Devin uses Claude-compatible payloads but its own lifecycle event set; normalize those event names while keeping Devin attribution.
export const normalizeDevinEvent: HookNormalizer = function (
  state,
  eventName,
  promptText,
  paneKey,
  hookPayload
) {
  if (eventName === 'SessionStart') {
    // Why: Devin emits SessionStart on idle TUI open/resume; mapping it to 'working' showed a spinner before the user typed, so only UserPromptSubmit/tool activity may create a row.
    clearPaneTurnCacheState(state, paneKey)
    return null
  }

  const stateName =
    eventName === 'UserPromptSubmit' ||
    eventName === 'PreToolUse' ||
    eventName === 'PostToolUse' ||
    eventName === 'PostCompaction'
      ? 'working'
      : eventName === 'PermissionRequest'
        ? 'waiting'
        : eventName === 'Stop' || eventName === 'SessionEnd'
          ? 'done'
          : null

  if (!stateName) {
    return null
  }

  const interrupted =
    eventName === 'Stop' && hookPayload['is_interrupt'] === true ? true : undefined

  return normalizeAgentStatusPayload({
    state: stateName,
    ...resolveProviderTurnFields('devin', state, paneKey, eventName, promptText, hookPayload),
    agentType: 'devin',
    interrupted
  })
}
