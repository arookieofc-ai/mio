import type { ToolSnapshot } from '../../listener-event'
import {
  toolUpdateFromFields,
  extractToolResponseText,
  readFirstString,
  setToolOutputMessage
} from '../../interactive-tool'

export function extractHermesToolFields(
  eventName: unknown,
  hookPayload: Record<string, unknown>
): ToolSnapshot {
  if (
    eventName === 'pre_tool_call' ||
    eventName === 'post_tool_call' ||
    eventName === 'pre_approval_request' ||
    eventName === 'post_approval_response'
  ) {
    const toolName =
      readFirstString(hookPayload, ['tool_name', 'name']) ??
      (eventName === 'pre_approval_request' || eventName === 'post_approval_response'
        ? 'approval'
        : undefined)
    const update = toolUpdateFromFields(toolName, hookPayload, ['tool_input', 'args', 'input'], {
      allowFallback: true,
      textFields: ['command', 'description']
    })
    if (eventName === 'post_tool_call') {
      setToolOutputMessage(
        update,
        extractToolResponseText(hookPayload.result) ??
          extractToolResponseText(hookPayload.tool_response) ??
          extractToolResponseText(hookPayload.output)
      )
    }
    return update
  }
  if (eventName === 'post_llm_call') {
    const message = readFirstString(hookPayload, [
      'last_assistant_message',
      'assistant_response',
      'response_text'
    ])
    if (message) {
      return { lastAssistantMessage: message }
    }
  }
  return {}
}
