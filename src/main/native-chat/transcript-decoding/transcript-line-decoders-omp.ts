// OMP history is a tree, but this stateless decoder renders file order, including abandoned branches.
// Correct branch selection requires state across records.

import {
  NATIVE_CHAT_INTERRUPTED_STATUS_TEXT,
  type NativeChatBlock,
  type NativeChatMessage
} from '../../../shared/native-chat/native-chat-types'
import type { AgentSessionTokenUsage } from '../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { NATIVE_CHAT_ADVISOR_PRESENTATION } from '../../../shared/native-chat/transcript/notices/native-chat-notice'
import { buildImageDataUri } from '../../../shared/file-preview/image-data-uri'
import { asRecord } from '../../ai-vault/parsing/session-record-fields'
import { extractString } from '../../../shared/text/trimmed-string'
import { parseJsonObject } from '../../ai-vault/parsing/session-json-object'
import { nullableTimestampMs as parseTimestamp } from '../../ai-vault/parsing/session-record-time'
import {
  toolCallBlock,
  toolResultBlock,
  transcriptContentBlocks,
  transcriptMessage
} from './transcript-record-blocks'

export function decodeOmpTranscriptLine(
  line: string,
  fallbackId: string
): NativeChatMessage | null {
  const record = parseJsonObject(line)
  if (
    !record ||
    (record.type !== 'message' && record.type !== 'custom_message' && record.type !== 'compaction')
  ) {
    return null
  }
  const id = extractString(record.id) ?? fallbackId
  const timestamp = parseTimestamp(record.timestamp)

  if (record.type === 'compaction') {
    // Compaction invalidates earlier context measurements.
    return transcriptMessage(
      id,
      'system',
      [{ type: 'text', text: 'Context compacted', presentation: 'compaction' }],
      timestamp
    )
  }

  if (record.type === 'custom_message') {
    const customBlocks = displayedCustomMessageBlocks(record)
    return customBlocks.length === 0
      ? null
      : transcriptMessage(id, 'system', customBlocks, timestamp)
  }

  const message = asRecord(record.message)
  if (!message) {
    return null
  }
  const role = extractString(message.role)

  if (role === 'toolResult') {
    const result = toolResultBlock(
      message.content,
      extractString(message.toolCallId),
      message.isError === true
    )
    return transcriptMessage(id, 'tool', [result], timestamp)
  }

  if (role === 'bashExecution' || role === 'pythonExecution') {
    // Execution cells have no content array; render invocation/output as a collapsible tool turn.
    return transcriptMessage(id, 'tool', ompExecutionBlocks(role, message), timestamp)
  }

  if (role === 'fileMention') {
    // Render mentioned paths only; embedded auto-read file contents would bury the conversation.
    const paths = ompFileMentionPaths(message.files)
    const text = paths.map((path) => `@${path}`).join('\n')
    return text ? transcriptMessage(id, 'system', text, timestamp) : null
  }

  // Pre-v3 custom/hookMessage rows use the same display gate as current custom_message rows.
  if ((role === 'custom' || role === 'hookMessage') && message.display !== true) {
    return null
  }
  const blocks = transcriptContentBlocks(message.content, ompContentBlock)
  if (blocks.length === 0) {
    // Empty aborted messages still need interruption status; preserve any partial content otherwise.
    return role === 'assistant' && message.stopReason === 'aborted'
      ? transcriptMessage(id, 'system', NATIVE_CHAT_INTERRUPTED_STATUS_TEXT, timestamp)
      : null
  }
  if (role === 'assistant') {
    return { ...transcriptMessage(id, role, blocks, timestamp), ...ompServing(message) }
  }
  return transcriptMessage(id, role === 'user' ? 'user' : 'system', blocks, timestamp)
}

function ompServing(
  message: Record<string, unknown>
): Pick<NativeChatMessage, 'model' | 'provider' | 'usage'> {
  const model = extractString(message.model)
  const provider = extractString(message.provider)
  // Match OMP’s context gauge, which excludes failed/aborted reply accounting.
  const usage =
    message.stopReason === 'aborted' || message.stopReason === 'error'
      ? null
      : ompTokenUsage(message.usage)
  return {
    ...(model ? { model } : {}),
    ...(provider ? { provider } : {}),
    ...(usage ? { usage } : {})
  }
}

function ompTokenUsage(value: unknown): AgentSessionTokenUsage | null {
  const usage = asRecord(value)
  if (!usage) {
    return null
  }
  return {
    inputTokens: tokenCount(usage.input),
    cacheCreationInputTokens: tokenCount(usage.cacheWrite),
    cacheReadInputTokens: tokenCount(usage.cacheRead),
    outputTokens: tokenCount(usage.output)
  }
}

function tokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function ompExecutionBlocks(
  role: 'bashExecution' | 'pythonExecution',
  message: Record<string, unknown>
): NativeChatBlock[] {
  const isBash = role === 'bashExecution'
  // Preserve whitespace meaningful in source/output; extractString trims it.
  const source = isBash ? message.command : message.code
  const output = message.output
  // JSON omits undefined exitCode on cancellation; cancelled must distinguish it from success.
  const failed =
    message.cancelled === true || (typeof message.exitCode === 'number' && message.exitCode !== 0)
  return [
    {
      type: 'tool-call',
      name: isBash ? 'bash' : 'python',
      input: typeof source === 'string' ? source : ''
    },
    {
      type: 'tool-result',
      output: typeof output === 'string' ? output : '',
      ...(failed ? { isError: true } : {})
    }
  ]
}

function ompFileMentionPaths(files: unknown): string[] {
  if (!Array.isArray(files)) {
    return []
  }
  const paths: string[] = []
  for (const file of files) {
    const path = extractString(asRecord(file)?.path)
    if (path) {
      paths.push(path)
    }
  }
  return paths
}

/** An extension's custom message, shared by OMP and Pi; undisplayed ones are hidden extension state. */
export function displayedCustomMessageBlocks(record: Record<string, unknown>): NativeChatBlock[] {
  return record.display === true ? ompCustomMessageBlocks(record) : []
}

function ompCustomMessageBlocks(record: Record<string, unknown>): NativeChatBlock[] {
  if (record.customType !== 'advisor') {
    return transcriptContentBlocks(record.content, ompContentBlock)
  }
  // OMP shows advisor cards from their notes; the content is the model-facing <advisory> markup.
  const notes = asRecord(record.details)?.notes
  const lines = (Array.isArray(notes) ? notes : []).flatMap((value) => {
    const entry = asRecord(value)
    const note = extractString(entry?.note)
    if (!note) {
      return []
    }
    const source = extractString(entry?.advisor) ?? 'Advisor'
    const severity = extractString(entry?.severity)
    return [`${source}${severity ? ` (${severity})` : ''}: ${note}`]
  })
  return lines.length === 0
    ? []
    : [{ type: 'text', text: lines.join('\n'), presentation: NATIVE_CHAT_ADVISOR_PRESENTATION }]
}

function ompContentBlock(item: unknown): NativeChatBlock | null {
  const record = asRecord(item)
  if (!record) {
    return null
  }
  switch (record.type) {
    case 'text': {
      const text = extractString(record.text)
      return text ? { type: 'text', text } : null
    }
    case 'thinking': {
      const text = extractString(record.thinking) ?? extractString(record.text)
      return text ? { type: 'text', text } : null
    }
    case 'toolCall':
      return toolCallBlock(record.name, record.arguments, record.id)
    case 'image': {
      const data = extractString(record.data)
      const url =
        data && !data.startsWith('blob:')
          ? buildImageDataUri(extractString(record.mimeType) ?? undefined, data)
          : null
      return url ? { type: 'image-ref', url } : null
    }
    default:
      return null
  }
}
