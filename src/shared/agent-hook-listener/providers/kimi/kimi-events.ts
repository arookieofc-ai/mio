import { normalizeAgentStatusPayload } from '../../../agent-status/contracts/agent-status-types'
import { shouldIgnoreCompactContinuationUserPromptSubmit } from '../../prompt-fields'
import { resolveProviderTurnFields, type HookNormalizer } from '../../provider-event-routing'
import { readString } from '../../tool-input-preview'

// Auto-allowed AskUserQuestion still blocks a human on PreToolUse.
export function isKimiUserInputTool(toolName: string | undefined): boolean {
  return toolName?.replaceAll(/[^a-z0-9]/gi, '').toLowerCase() === 'askuserquestion'
}

// Normalize Claude-shaped events while retaining Kimi attribution.
export const normalizeKimiEvent: HookNormalizer = function (
  state,
  eventName,
  promptText,
  paneKey,
  hookPayload
) {
  if (shouldIgnoreCompactContinuationUserPromptSubmit(eventName, promptText)) {
    return null
  }
  if (eventName === 'SessionStart') {
    // Why: a resumed session's only pre-prompt signal, so its id stays resumable at the next quit
    // (#31311); `startup` fires mid-submit of the first message, so it is not an idle boundary.
    return hookPayload['source'] === 'resume'
      ? normalizeAgentStatusPayload({
          state: 'done',
          prompt: '',
          agentType: 'kimi',
          sessionBoundary: true
        })
      : null
  }

  const toolName = readString(hookPayload, 'tool_name')
  const isUserInputTool = isKimiUserInputTool(toolName)

  let stateName: 'working' | 'waiting' | 'done' | null = null
  if (
    eventName === 'UserPromptSubmit' ||
    eventName === 'PostToolUse' ||
    eventName === 'PostToolUseFailure' ||
    (eventName === 'PreToolUse' && !isUserInputTool)
  ) {
    stateName = 'working'
  } else if (eventName === 'PermissionRequest' || (eventName === 'PreToolUse' && isUserInputTool)) {
    stateName = 'waiting'
  } else if (eventName === 'Stop' || eventName === 'StopFailure' || eventName === 'Interrupt') {
    stateName = 'done'
  }

  if (!stateName) {
    return null
  }

  return normalizeAgentStatusPayload({
    state: stateName,
    ...resolveProviderTurnFields('kimi', state, paneKey, eventName, promptText, hookPayload),
    agentType: 'kimi',
    // Why: Kimi ends a cancelled turn with Interrupt and never sends Stop for it.
    interrupted: eventName === 'Interrupt' ? true : undefined,
    mainAgent:
      eventName === 'StopFailure'
        ? { state: 'done', outcome: 'failure', stateStartedAt: Date.now() }
        : undefined
  })
}
