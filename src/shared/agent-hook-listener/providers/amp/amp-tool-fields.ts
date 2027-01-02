import type { ToolSnapshot } from '../../listener-event'
import {
  toolUpdateFromFields,
  readFirstString,
  extractToolResponseText,
  setToolOutputMessage
} from '../../interactive-tool'

export function extractAmpToolFields(
  eventName: unknown,
  hookPayload: Record<string, unknown>
): ToolSnapshot {
  if (eventName === 'tool.call' || eventName === 'tool.result') {
    const toolName = readFirstString(hookPayload, ['tool', 'toolName', 'name'])
    const update = toolUpdateFromFields(
      toolName,
      hookPayload,
      ['input', 'tool_input', 'arguments'],
      { allowFallback: true }
    )
    if (eventName === 'tool.result') {
      setToolOutputMessage(
        update,
        readFirstString(hookPayload, ['error', 'output', 'result', 'message']) ??
          extractToolResponseText(hookPayload.output) ??
          extractToolResponseText(hookPayload.result)
      )
    }
    return update
  }
  return {}
}
