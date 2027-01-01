import {
  NATIVE_CHAT_INTERRUPTED_STATUS_TEXT,
  type NativeChatBlock,
  type NativeChatMessage
} from '../../../shared/native-chat/native-chat-types'
import { NATIVE_CHAT_NOTICE_COPY } from '../../../shared/native-chat/transcript/notices/native-chat-notice'
import { asRecord } from '../../ai-vault/parsing/session-record-fields'
import { extractString } from '../../../shared/text/trimmed-string'
import { parseJsonObject } from '../../ai-vault/parsing/session-json-object'
import { nullableTimestampMs as parseTimestamp } from '../../ai-vault/parsing/session-record-time'
import {
  claudeContentBlocks,
  toolCallBlock,
  toolResultBlock,
  transcriptMessage
} from './transcript-record-blocks'
import { CODEX_EVENT_TURN_ABORTED } from './transcript-turn-markers'
import { codexRolloutItem } from '../../codex/history/rollouts/codex-rollout-item-projection'
import { codexImageItemBody } from '../../codex/structured/items/codex-image-item-translation'

/** Paginated completed items own visible messages; response tools retain their legacy format. */
export function isCodexVisibleHistoryRecord(
  record: Record<string, unknown> | null,
  paginated: boolean
): boolean {
  const payload = asRecord(record?.payload)
  return (
    !paginated ||
    !(
      (record?.type === 'response_item' &&
        ['message', 'reasoning', 'image_generation_call'].includes(String(payload?.type))) ||
      (record?.type === 'event_msg' &&
        (payload?.type === 'user_message' || payload?.type === 'agent_message'))
    )
  )
}

export function decodeCodexTranscriptLine(
  line: string,
  fallbackId: string,
  options?: { historyImport: true }
): NativeChatMessage | null {
  const record = parseJsonObject(line)
  if (!record) {
    return null
  }
  const payload = asRecord(record.payload)
  if (!payload) {
    const id = extractString(record.id) ?? fallbackId
    return codexResponseItem(record, id, parseTimestamp(record.timestamp), codexTurnItemBlocks)
  }
  const timestamp = parseTimestamp(record.timestamp)
  const baseId = extractString(payload.id) ?? fallbackId

  if (record.type === 'response_item') {
    // Paginated rollouts (records carry an ordinal) show the completed item instead.
    if (payload.type === 'image_generation_call' && typeof record.ordinal === 'number') {
      return null
    }
    return codexResponseItem(payload, baseId, timestamp)
  }
  if (record.type === 'event_msg') {
    return codexEventMessage(payload, baseId, timestamp, options?.historyImport === true)
  }
  return null
}

function codexResponseItem(
  payload: Record<string, unknown>,
  id: string,
  timestamp: number | null,
  decodeBlocks = claudeContentBlocks
): NativeChatMessage | null {
  if (payload.type === 'message') {
    const role =
      payload.role === 'assistant' ? 'assistant' : payload.role === 'user' ? 'user' : null
    if (!role) {
      return null
    }
    const decodedBlocks = decodeBlocks(payload.content)
    const blocks =
      role === 'user' ? decodedBlocks.filter((block) => !isSkillContext(block)) : decodedBlocks
    return blocks.length ? transcriptMessage(id, role, blocks, timestamp) : null
  }
  if (payload.type === 'reasoning') {
    const text = extractString(payload.text) ?? codexSummaryText(payload.summary)
    return text ? transcriptMessage(id, 'reasoning', text, timestamp) : null
  }
  if (
    payload.type === 'function_call' ||
    payload.type === 'local_shell_call' ||
    payload.type === 'custom_tool_call'
  ) {
    const call = toolCallBlock(payload.name, codexCallInput(payload), payload.call_id)
    return transcriptMessage(id, 'assistant', [call], timestamp)
  }
  if (payload.type === 'image_generation_call') {
    return codexGeneratedImage({ ...payload, type: 'ImageGeneration' }, id, timestamp)
  }
  if (payload.type === 'function_call_output' || payload.type === 'custom_tool_call_output') {
    const result = codexToolResult(payload.output, extractString(payload.call_id))
    return transcriptMessage(id, 'tool', [result], timestamp)
  }
  return null
}

// Explicit skill expansions are model context, not the user's recorded prompt.
function isSkillContext(block: NativeChatBlock): boolean {
  return block.type === 'text' && block.text.trimStart().slice(0, 7).toLowerCase() === '<skill>'
}

function codexEventMessage(
  payload: Record<string, unknown>,
  id: string,
  timestamp: number | null,
  historyImport: boolean
): NativeChatMessage | null {
  if (payload.type === CODEX_EVENT_TURN_ABORTED) {
    return transcriptMessage(id, 'system', NATIVE_CHAT_INTERRUPTED_STATUS_TEXT, timestamp)
  }
  // Legacy rollouts persist this event; paginated rollouts persist a ContextCompaction item instead.
  if (payload.type === 'context_compacted') {
    return codexCompactionMarker(id, timestamp)
  }
  if (payload.type === 'item_completed') {
    return codexCompletedTurnItem(payload, id, timestamp, historyImport)
  }
  if (payload.type === 'user_message' || payload.type === 'agent_message') {
    const role = payload.type === 'user_message' ? 'user' : 'assistant'
    const text = extractString(payload.message)
    return text ? transcriptMessage(id, role, text, timestamp) : null
  }
  return null
}

function codexCompletedTurnItem(
  payload: Record<string, unknown>,
  fallbackId: string,
  timestamp: number | null,
  historyImport: boolean
): NativeChatMessage | null {
  const item = asRecord(payload.item)
  if (!item) {
    return null
  }
  const id = extractString(item.id) ?? fallbackId
  if (historyImport && item.type === 'Reasoning') {
    return codexResponseItem(
      {
        type: 'reasoning',
        text: codexSummaryText(item.summary_text) ?? codexSummaryText(item.raw_content)
      },
      id,
      timestamp
    )
  }
  if (item.type === 'ContextCompaction') {
    return codexCompactionMarker(id, timestamp)
  }
  if (item.type === 'ImageGeneration' || item.kind === 'image_gen.generation') {
    return codexGeneratedImage(item, id, timestamp)
  }
  const blocks = codexTurnItemBlocks(item.content)
  if (blocks.length === 0) {
    return null
  }
  if (item.type === 'UserMessage' || item.type === 'user_message') {
    return transcriptMessage(id, 'user', blocks, timestamp)
  }
  if (item.type === 'AgentMessage' || item.type === 'agent_message') {
    return transcriptMessage(id, 'assistant', blocks, timestamp)
  }
  return null
}

function codexGeneratedImage(raw: Record<string, unknown>, id: string, timestamp: number | null) {
  const item = typeof raw.status === 'string' ? codexRolloutItem(raw) : null
  const blocks = item?.type === 'imageGeneration' ? codexImageItemBody(item).blocks : null
  return blocks ? transcriptMessage(id, 'assistant', blocks, timestamp) : null
}

function codexCompactionMarker(id: string, timestamp: number | null): NativeChatMessage {
  return transcriptMessage(
    id,
    'system',
    [{ type: 'text', text: NATIVE_CHAT_NOTICE_COPY.compaction, presentation: 'compaction' }],
    timestamp
  )
}

function codexTurnItemBlocks(content: unknown): NativeChatBlock[] {
  if (!Array.isArray(content)) {
    return []
  }
  const blocks: NativeChatBlock[] = []
  for (const value of content) {
    const item = asRecord(value)
    if (!item) {
      continue
    }
    if (
      item.type === 'text' ||
      item.type === 'Text' ||
      item.type === 'input_text' ||
      item.type === 'output_text'
    ) {
      const text = extractString(item.text)
      if (text) {
        blocks.push({ type: 'text', text })
      }
      continue
    }
    if (item.type === 'image' || item.type === 'Image' || item.type === 'input_image') {
      const url = extractString(item.image_url) ?? extractString(item.url)
      if (url) {
        blocks.push({ type: 'image-ref', url })
      }
      continue
    }
    if (item.type === 'local_image' || item.type === 'LocalImage') {
      const path = extractString(item.path)
      if (path) {
        blocks.push({ type: 'image-ref', path })
      }
    }
  }
  return blocks
}

/** Preserve raw argument shape for all consumers; callers needing structure decode it themselves. */
function codexCallInput(payload: Record<string, unknown>): unknown {
  if (payload.arguments !== undefined) {
    return payload.arguments
  }
  return payload.input ?? payload.action ?? null
}

function codexToolResult(output: unknown, callId: string | null): NativeChatBlock {
  const record = asRecord(output)
  const isError = record?.success === false || record?.is_error === true
  return toolResultBlock(record?.content ?? record?.output ?? output, callId, isError)
}

function codexSummaryText(summary: unknown): string | null {
  if (!Array.isArray(summary)) {
    return null
  }
  const parts: string[] = []
  for (const item of summary) {
    const text = extractString(asRecord(item)?.text) ?? extractString(item)
    if (text) {
      parts.push(text)
    }
  }
  return parts.length ? parts.join('\n') : null
}
