import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import { extractAntigravityUserRequest } from '../../../shared/agent-hook-listener/transcript-lines'
import { extractString } from '../../../shared/text/trimmed-string'
import { nullableTimestampMs } from '../../ai-vault/parsing/session-record-time'
import { transcriptRecord } from './transcript-record-blocks'

export function isAntigravitySystemMessageRecord(record: Record<string, unknown>): boolean {
  return extractString(record.type) === 'SYSTEM_MESSAGE'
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
  const timestamp = nullableTimestampMs(record.created_at)
  const recordId = `step:${step}`
  if (
    (source === 'USER_EXPLICIT' || source === 'USER') &&
    (type === 'USER_INPUT' || type === 'REQUEST')
  ) {
    const text = extractAntigravityUserRequest(content)
    return text ? transcriptRecord(recordId, 'user', text, timestamp) : null
  }
  if (source === 'MODEL' && type === 'PLANNER_RESPONSE' && content.trim()) {
    return transcriptRecord(recordId, 'assistant', content, timestamp, extractString(record.model))
  }
  return null
}
