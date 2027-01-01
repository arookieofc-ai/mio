import { normalizeAgentStatusPayload } from '../../../agent-status/contracts/agent-status-types'
import { resolvePrompt, resolveToolState } from '../../prompt-fields'
import {
  extractToolFields,
  isNewTurnEvent,
  type HookNormalizer
} from '../../provider-event-routing'

/** Agent-config Kiro hooks use Claude-shaped fields without permission/notification events; approval pauses remain working. Subagents have their own config/hooks, not the lead's. */
export const normalizeKiroEvent: HookNormalizer = function (
  state,
  eventName,
  promptText,
  paneKey,
  hookPayload
) {
  let stateName: 'working' | 'done'
  switch (eventName) {
    case 'userPromptSubmit':
    case 'preToolUse':
    case 'postToolUse':
    case 'UserPromptSubmit':
    case 'PreToolUse':
    case 'PostToolUse':
      stateName = 'working'
      break
    case 'agentSpawn':
    case 'stop':
    case 'Stop':
    case 'SessionEnd':
      stateName = 'done'
      break
    // V3 fires SessionStart lazily, just before the first prompt; done would flash idle mid-turn.
    default:
      return null
  }

  const resetOnNewTurn = isNewTurnEvent('kiro', eventName)
  const update = extractToolFields('kiro', eventName, hookPayload)
  // A done event with no reply must not show the turn's last tool output instead.
  if (
    stateName === 'done' &&
    update.lastAssistantMessage === undefined &&
    state.lastToolByPaneKey.get(paneKey)?.lastAssistantMessageIsToolOutput
  ) {
    update.clearLastAssistantMessage = true
  }
  const snapshot = resolveToolState(state, paneKey, update, { resetOnNewTurn })

  return normalizeAgentStatusPayload({
    state: stateName,
    prompt: resolvePrompt(state, paneKey, promptText, { resetOnNewTurn }),
    agentType: 'kiro',
    toolName: snapshot.toolName,
    toolInput: snapshot.toolInput,
    lastAssistantMessage: snapshot.lastAssistantMessage,
    lastAssistantMessageIsToolOutput: snapshot.lastAssistantMessageIsToolOutput
  })
}
