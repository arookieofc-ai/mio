import { isAskUserQuestionTool } from '../../../agent-status/lifecycle/agent-question-answered-intent'
import { normalizeAgentStatusPayload } from '../../../agent-status/contracts/agent-status-types'
import { shouldIgnoreCompactContinuationUserPromptSubmit } from '../../prompt-fields'
import { resolveProviderTurnFields, type HookNormalizer } from '../../provider-event-routing'
import { readString } from '../../tool-input-preview'

// ZCode configured-runner-input emits Claude-compatible aliases beside native camelCase; reuse Claude tool fields with ZCode identity.
const ZCODE_IDLE_SESSION_START_SOURCES: ReadonlySet<string> = new Set([
  'startup',
  'resume',
  'clear'
])

type ZCodeTurn = {
  stateName: 'working' | 'waiting' | 'done'
  /** Only SessionStart lands a boundary row, and only for an idle source. */
  sessionBoundary?: true
}

function readZCodeTurn(eventName: unknown, hookPayload: Record<string, unknown>): ZCodeTurn | null {
  switch (eventName) {
    case 'SessionStart': {
      // Only idle SessionStart sources settle; compact remains mid-turn.
      const source = hookPayload['source']
      return typeof source === 'string' && ZCODE_IDLE_SESSION_START_SOURCES.has(source)
        ? { stateName: 'done', sessionBoundary: true }
        : null
    }
    case 'UserPromptSubmit':
    case 'PostToolUse':
    case 'PostToolUseFailure':
      return { stateName: 'working' }
    case 'PreToolUse':
      // ZCode AskUserQuestion uses Claude's questions/options shape.
      return {
        stateName: isAskUserQuestionTool(readString(hookPayload, 'tool_name'))
          ? 'waiting'
          : 'working'
      }
    // ZCode emits PermissionRequest only with a displayed human approval, never for auto-approved calls (permission-flow.ts).
    case 'PermissionRequest':
      return { stateName: 'waiting' }
    case 'Stop':
      return { stateName: 'done' }
    default:
      return null
  }
}

export const normalizeZCodeEvent: HookNormalizer = function (
  state,
  eventName,
  promptText,
  paneKey,
  hookPayload
) {
  if (shouldIgnoreCompactContinuationUserPromptSubmit(eventName, promptText)) {
    return null
  }
  const turn = readZCodeTurn(eventName, hookPayload)
  if (!turn) {
    return null
  }

  return normalizeAgentStatusPayload({
    state: turn.stateName,
    ...resolveProviderTurnFields('zcode', state, paneKey, eventName, promptText, hookPayload),
    agentType: 'zcode',
    sessionBoundary: turn.sessionBoundary,
    interrupted: eventName === 'Stop' && hookPayload['is_interrupt'] === true ? true : undefined
  })
}
