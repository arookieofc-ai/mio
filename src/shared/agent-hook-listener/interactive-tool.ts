import { isNonNullObject } from '../validation/is-record'
import { isAskUserQuestionTool } from '../agent-status/lifecycle/agent-question-answered-intent'
import type { ToolSnapshot } from './listener-event'
import {
  deriveFallbackToolInputPreview,
  deriveToolInputPreview,
  hasAnyOwnField,
  readString,
  toolUpdate
} from './tool-input-preview'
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
  if (isNonNullObject(toolInput)) {
    const direct =
      toolInput.command ??
      toolInput.file_path ??
      toolInput.path ??
      toolInput.url ??
      toolInput.pattern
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

/** Prefer every tool-specific preview before trying generic keys for plugin tools. */
export function toolUpdateFromFields(
  toolName: string | undefined,
  payload: Record<string, unknown>,
  fields: readonly string[],
  options?: { allowFallback?: boolean; textFields?: readonly string[]; nestedInput?: unknown }
): ToolSnapshot {
  function firstPreview(preview: (input: unknown) => string | undefined): string | undefined {
    for (const field of fields) {
      const value = preview(payload[field])
      if (value !== undefined) {
        return value
      }
    }
    return undefined
  }
  const textFields = options?.textFields ?? []
  const toolInput =
    firstPreview((input) => deriveToolInputPreview(toolName, input)) ??
    deriveToolInputPreview(toolName, options?.nestedInput) ??
    (options?.allowFallback ? firstPreview(deriveFallbackToolInputPreview) : undefined) ??
    readFirstString(payload, textFields)
  return toolUpdate(
    { toolName, toolInput },
    {
      hasToolInputField:
        hasAnyOwnField(payload, fields) ||
        hasAnyOwnField(payload, textFields) ||
        options?.nestedInput !== undefined
    }
  )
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
  if (!isNonNullObject(toolResponse)) {
    return undefined
  }
  const directText = readFirstString(toolResponse, [
    'text_result_for_llm',
    'textResultForLlm',
    'text'
  ])
  if (directText) {
    return directText
  }
  const content = toolResponse.content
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
