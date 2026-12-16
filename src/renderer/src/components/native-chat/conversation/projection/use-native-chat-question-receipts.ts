import { useMemo } from 'react'
import type { AgentJournalRenderItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { rowsBesideStreamedTextAndToolOutput } from '../../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { desktopStructuredTranscript } from './structured-agent-session-message-projection'

/** Answered questions' receipts by message, from one incremental transcript stream per list. */
export function useNativeChatQuestionReceipts(
  journalItems: readonly AgentJournalRenderItem[] | undefined
) {
  const receipts = useMemo(() => desktopStructuredTranscript.receiptStream(), [])
  // Receipts read questions and answers, never reply text, so a streaming reply leaves them be.
  const savedItems = journalItems && rowsBesideStreamedTextAndToolOutput(journalItems)
  return useMemo(() => (savedItems ? receipts(savedItems) : new Map()), [savedItems, receipts])
}
