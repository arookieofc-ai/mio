import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'

/** journal_events.changes_json: identities only; readers load current rows for bodies. */
export type JournalDomainEventChanges = {
  items: { itemId: string; revision: number; sequence: number; sequenceIndex: number }[]
  submissions: string[]
  cards: string[]
  removedItemIds?: string[]
}

export function journalDomainEventItem(item: AgentJournalRenderItem) {
  return {
    itemId: item.itemId,
    revision: item.revision,
    sequence: item.sequence,
    sequenceIndex: item.sequenceIndex ?? 0
  }
}
