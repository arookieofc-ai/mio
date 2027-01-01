import type { ToolSnapshot } from '../../listener-event'
import {
  toolUpdateFromFields,
  readFirstString,
  readStopAssistantMessage,
  setToolOutputFromHookResponse
} from '../../interactive-tool'
import { readLastCommandCodeAssistantFromTranscript } from '../../command-code-transcript'

export function extractCommandCodeToolFields(
  eventName: unknown,
  hookPayload: Record<string, unknown>
): ToolSnapshot {
  if (eventName === 'PreToolUse' || eventName === 'PostToolUse') {
    const toolName = readFirstString(hookPayload, ['tool_name', 'toolName', 'tool_display_name'])
    const update = toolUpdateFromFields(toolName, hookPayload, ['tool_input'], {
      allowFallback: true
    })
    if (eventName === 'PostToolUse') {
      setToolOutputFromHookResponse(update, hookPayload)
    }
    return update
  }
  if (eventName === 'Stop') {
    const text = readStopAssistantMessage(hookPayload, () =>
      readLastCommandCodeAssistantFromTranscript(
        hookPayload.transcript_path ?? hookPayload.transcriptPath
      )
    )
    return text ? { lastAssistantMessage: text } : {}
  }
  return {}
}
