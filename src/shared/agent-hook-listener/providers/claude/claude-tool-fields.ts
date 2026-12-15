import type { ToolSnapshot } from '../../listener-event'
import {
  deriveToolInputPreview,
  hasOwnField,
  readString,
  toolUpdate
} from '../../tool-input-preview'
import {
  clearActiveToolFieldsUpdate,
  deriveInteractivePrompt,
  extractToolResponseText,
  readStopAssistantMessage,
  setToolOutputMessage
} from '../../interactive-tool'
import { readLastAssistantFromTranscript } from '../../transcript-lines'

export function extractClaudeToolFields(
  eventName: unknown,
  hookPayload: Record<string, unknown>
): ToolSnapshot {
  const update: ToolSnapshot = {}
  if (eventName === 'PostToolUseFailure') {
    Object.assign(update, clearActiveToolFieldsUpdate())
  } else if (
    eventName === 'PreToolUse' ||
    eventName === 'PostToolUse' ||
    eventName === 'PermissionRequest'
  ) {
    const toolName = readString(hookPayload, 'tool_name')
    Object.assign(
      update,
      toolUpdate(
        {
          toolName,
          toolInput: deriveToolInputPreview(toolName, hookPayload.tool_input),
          interactivePrompt: deriveInteractivePrompt(
            toolName,
            hookPayload.tool_input,
            eventName,
            // Why: with no suggestions, Claude's option 2 is No or "switch to auto mode", not a saved rule.
            Array.isArray(hookPayload.permission_suggestions) &&
              hookPayload.permission_suggestions.length === 0
              ? { noAlways: true }
              : undefined
          )
        },
        { hasToolInputField: hasOwnField(hookPayload, 'tool_input') }
      )
    )
  }
  if (eventName === 'PostToolUse' || eventName === 'PostToolUseFailure') {
    setToolOutputMessage(
      update,
      extractToolResponseText(hookPayload.tool_response) ??
        (eventName === 'PostToolUseFailure'
          ? (readString(hookPayload, 'error') ?? readString(hookPayload, 'message'))
          : undefined)
    )
  }
  if (eventName === 'Stop') {
    const text = readStopAssistantMessage(hookPayload, () =>
      readLastAssistantFromTranscript(hookPayload.transcript_path)
    )
    if (text) {
      update.lastAssistantMessage = text
    }
  }
  return update
}
