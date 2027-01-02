import { asRecord } from '../../ai-vault/parsing/session-record-fields'
import type {
  NativeChatImageRefBlock,
  NativeChatMessage
} from '../../../shared/native-chat/native-chat-types'
import { extractAntigravityUserRequest } from '../../../shared/agent-hook-listener/transcript-lines'
import { extractString } from '../../../shared/text/trimmed-string'
import { parseJsonObject } from '../../ai-vault/parsing/session-json-object'
import { timestampMs } from '../../ai-vault/parsing/session-record-time'

/** One agy transcript step as chat history: the person's request or the model's reply text.
 *  Tool steps, system notices and checkpoints stay in agy's own conversation, which the chat
 *  resumes, so only the conversation's words are shown. */
export function decodeAntigravityTranscriptLine(
  line: string
): { recordId: string; message: NativeChatMessage } | null {
  const record = parseJsonObject(line)
  return record ? decodeAntigravityTranscriptRecord(record) : null
}

export function isAntigravitySystemMessageRecord(record: Record<string, unknown>): boolean {
  return extractString(record.type) === 'SYSTEM_MESSAGE'
}

function antigravityImageRefs(media: unknown): NativeChatImageRefBlock[] {
  return Array.isArray(media)
    ? media.flatMap((entry) => {
        const path = extractString(asRecord(entry)?.uri)
        return path ? [{ type: 'image-ref' as const, path }] : []
      })
    : []
}

export function decodeAntigravityTranscriptRecord(
  record: Record<string, unknown>
): { recordId: string; message: NativeChatMessage } | null {
  // Some agy builds write the step index as a string.
  const step = typeof record.step_index === 'number' ? String(record.step_index) : record.step_index
  if (typeof step !== 'string' || !/^\d+$/.test(step)) {
    return null
  }
  const source = extractString(record.source)
  const type = extractString(record.type)
  const content = typeof record.content === 'string' ? record.content : ''
  const parsedTime = timestampMs(record.created_at)
  const timestamp = Number.isFinite(parsedTime) ? parsedTime : null
  const recordId = `step:${step}`
  if (
    (source === 'USER_EXPLICIT' || source === 'USER') &&
    (type === 'USER_INPUT' || type === 'REQUEST')
  ) {
    const text = extractAntigravityUserRequest(content)
    // An image sent without words has an empty request; skipping it would shift every later turn.
    const blocks = text ? [{ type: 'text' as const, text }] : antigravityImageRefs(record.media)
    return blocks.length > 0
      ? {
          recordId,
          message: {
            id: recordId,
            role: 'user',
            blocks,
            timestamp,
            source: 'transcript'
          }
        }
      : null
  }
  if (source === 'MODEL' && type === 'PLANNER_RESPONSE' && content.trim()) {
    const model = extractString(record.model)
    return {
      recordId,
      message: {
        id: recordId,
        role: 'assistant',
        blocks: [{ type: 'text', text: content }],
        timestamp,
        source: 'transcript',
        ...(model ? { model } : {})
      }
    }
  }
  return null
}
