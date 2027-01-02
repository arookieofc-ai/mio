import { isRecord } from '../../../validation/is-record'
import type { ToolSnapshot } from '../../listener-event'
import {
  toolUpdateFromFields,
  readFirstString,
  readStopAssistantMessage,
  setToolOutputFromHookResponse
} from '../../interactive-tool'
import { readLastAssistantFromTranscript } from '../../transcript-lines'

export function isDroidPermissionNotification(message: string | undefined): boolean {
  if (!message) {
    return false
  }
  const lower = message.toLowerCase()
  // Why: 'confirm' is excluded — it false-positives on benign messages like "task confirmed" that aren't permission prompts.
  return lower.includes('permission') || lower.includes('approve') || lower.includes('approval')
}

export function isDroidIdleNotification(message: string | undefined): boolean {
  if (!message) {
    return false
  }
  const lower = message.toLowerCase()
  return lower.includes('waiting for your input') || lower.includes('waiting for input')
}

export function isDroidAskUserTool(toolName: string | undefined): boolean {
  if (!toolName) {
    return false
  }
  return toolName.replaceAll(/[^a-z0-9]/gi, '').toLowerCase() === 'askuser'
}

export function readDroidToolRiskLevel(hookPayload: Record<string, unknown>): string | undefined {
  const riskFields = ['riskLevel', 'risk_level']
  const directRisk = readFirstString(hookPayload, riskFields)
  if (directRisk) {
    return directRisk
  }

  for (const key of ['tool_input', 'input', 'arguments'] as const) {
    const value = hookPayload[key]
    if (!isRecord(value)) {
      continue
    }
    const nestedRisk = readFirstString(value, riskFields)
    if (nestedRisk) {
      return nestedRisk
    }
  }
  return undefined
}

export function isDroidHighRiskToolUse(hookPayload: Record<string, unknown>): boolean {
  return readDroidToolRiskLevel(hookPayload)?.trim().toLowerCase() === 'high'
}

export function extractDroidToolFields(
  eventName: unknown,
  hookPayload: Record<string, unknown>
): ToolSnapshot {
  if (eventName === 'PreToolUse' || eventName === 'PostToolUse') {
    const toolName = readFirstString(hookPayload, ['tool_name', 'name'])
    const update = toolUpdateFromFields(toolName, hookPayload, ['tool_input', 'input', 'arguments'])
    if (eventName === 'PostToolUse') {
      setToolOutputFromHookResponse(update, hookPayload)
    }
    return update
  }
  if (eventName === 'Stop') {
    const text = readStopAssistantMessage(hookPayload, () =>
      readLastAssistantFromTranscript(hookPayload.transcript_path)
    )
    return text ? { lastAssistantMessage: text } : {}
  }
  return {}
}
