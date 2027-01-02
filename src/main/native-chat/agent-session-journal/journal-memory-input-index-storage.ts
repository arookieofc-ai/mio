import type { JournalInputIndexStorage } from './journal-index-storage'
import { JournalInputPlaceIndex } from './input-order/journal-input-place-index'
import { MemoryJournalTurnSources } from './journal-memory-turn-sources'
import {
  memoryJournalInputEvidenceFacts,
  memoryJournalSubmissionLinkFacts
} from './journal-memory-input-facts'

export const memoryJournalInputIndexStorage: JournalInputIndexStorage = {
  map: () => new Map(),
  set: () => new Set(),
  evidenceFacts: memoryJournalInputEvidenceFacts,
  linkFacts: memoryJournalSubmissionLinkFacts,
  place: () => new JournalInputPlaceIndex(''),
  newestTurn: () => ({
    initializeFromItems: true,
    sources: new MemoryJournalTurnSources(),
    evidence: new Map(),
    reports: new Map(),
    boundary: 0
  })
}
