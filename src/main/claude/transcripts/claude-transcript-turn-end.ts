import { claudeRecord } from '../structured/journal/claude-structured-item-translation'
import {
  claudeMessageWithoutSyntheticText,
  isClaudeTranscriptErrorRow
} from '../../../shared/agent-hook-listener/providers/claude/transcripts/claude-synthetic-message'

/** A final reply's text, which ends a turn where Claude wrote no turn-duration row (most of its
 *  transcripts); a thinking line with the same stop reason can still be followed by more, and an
 *  auth/API error or synthetic repair frame never finishes a turn as a success. */
export function isClaudeTranscriptFinalReply(row: Record<string, unknown>): boolean {
  if (row.type !== 'assistant' || isClaudeTranscriptErrorRow(row)) {
    return false
  }
  const stripped = claudeMessageWithoutSyntheticText(row)
  if (!stripped) {
    return false
  }
  const message = claudeRecord(stripped.message)
  const content = Array.isArray(message?.content) ? message.content : []
  return (
    ['end_turn', 'stop_sequence'].includes(String(message?.stop_reason)) &&
    content.some((part) => claudeRecord(part)?.type === 'text') &&
    !content.some((part) => claudeRecord(part)?.type === 'tool_use')
  )
}
