import { isAskUserQuestionTool } from '../agent-status/lifecycle/agent-question-answered-intent'
import type { ToolSnapshot } from './listener-event'
import { readString, toolUpdate } from './tool-input-preview'
import { normalizeHookEventName } from './provider-event-names'
import { ellipsizeCodeUnits } from '../text/surrogate-safe-text-slice'
import { extractAssistantContentText, parseTranscriptRecord } from './transcript-entry-text'

/** Clear failed-tool metadata so compact rows show the error instead of an in-flight tool. */
export function clearActiveToolFieldsUpdate(): ToolSnapshot {
  return toolUpdate(
    { toolName: undefined, toolInput: undefined, interactivePrompt: undefined },
    { hasToolInputField: true }
  )
}

/** Drop the hook envelope keys a plugin merges into event properties so the serialized prompt holds only the question structure. */
export function stripHookEnvelopeKeys(record: Record<string, unknown>): Record<string, unknown> {
  const { hook_event_name: _h, hookEventName: _he, ...rest } = record
  return rest
}

/** One-line description of a tool call for an approval card (Bash command, file path, else clipped JSON). */
export function summarizeApprovalInput(toolInput: unknown): string {
  if (toolInput && typeof toolInput === 'object') {
    const obj = toolInput as Record<string, unknown>
    const direct = obj.command ?? obj.file_path ?? obj.path ?? obj.url ?? obj.pattern
    if (typeof direct === 'string' && direct.length > 0) {
      return ellipsizeCodeUnits(direct, 200)
    }
  }
  try {
    const json = JSON.stringify(toolInput) ?? ''
    return ellipsizeCodeUnits(json, 200)
  } catch {
    return ''
  }
}

/** Keep legacy AskUserQuestion {questions} shape; PermissionRequest approvals use {approval}, other events return undefined. */
export function deriveInteractivePrompt(
  toolName: string | undefined,
  toolInput: unknown,
  eventName?: unknown,
  approvalFacts?: { noAlways?: true }
): string | undefined {
  // Normalize provider casing; post-tool events must not recreate an answered card.
  const normalizedEventName = normalizeHookEventName(eventName)
  const isPostToolEvent =
    normalizedEventName === 'post_tool_use' || normalizedEventName === 'post_tool_use_failure'
  if (
    isAskUserQuestionTool(toolName) &&
    !isPostToolEvent &&
    toolInput !== undefined &&
    toolInput !== null
  ) {
    try {
      return JSON.stringify(toolInput)
    } catch {
      // Unserializable input must not throw on the hook hot path.
      return undefined
    }
  }
  if (eventName === 'PermissionRequest' && typeof toolName === 'string' && toolName.length > 0) {
    try {
      return JSON.stringify({
        approval: { tool: toolName, summary: summarizeApprovalInput(toolInput), ...approvalFacts }
      })
    } catch {
      return undefined
    }
  }
  return undefined
}

export function readFirstString(
  record: Record<string, unknown>,
  keys: readonly string[]
): string | undefined {
  for (const key of keys) {
    const value = readString(record, key)
    if (value) {
      return value
    }
  }
  return undefined
}

export function parseJsonObjectString(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? parseTranscriptRecord(value)
    : undefined
}

export function extractToolResponseText(toolResponse: unknown): string | undefined {
  if (typeof toolResponse === 'string' && toolResponse.length > 0) {
    return toolResponse
  }
  if (typeof toolResponse !== 'object' || toolResponse === null) {
    return undefined
  }
  const record = toolResponse as Record<string, unknown>
  const directText = readFirstString(record, ['text_result_for_llm', 'textResultForLlm', 'text'])
  if (directText) {
    return directText
  }
  const content = record.content
  return Array.isArray(content) ? extractAssistantContentText(content) : undefined
}

export function setToolOutputMessage(update: ToolSnapshot, text: string | undefined): void {
  if (text) {
    update.lastAssistantMessage = text
    update.lastAssistantMessageIsToolOutput = true
  }
}

export function setToolOutputFromHookResponse(
  update: ToolSnapshot,
  payload: Record<string, unknown>
): void {
  setToolOutputMessage(
    update,
    extractToolResponseText(payload.tool_response) ?? extractToolResponseText(payload.tool_output)
  )
}

export function readStopAssistantMessage(
  payload: Record<string, unknown>,
  readTranscript: () => string | undefined
): string | undefined {
  return readString(payload, 'last_assistant_message') ?? readTranscript()
}
