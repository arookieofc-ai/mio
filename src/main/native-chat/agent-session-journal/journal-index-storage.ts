import type { JournalInputPlaceIndex } from './input-order/journal-input-place-index'
import type { TurnSource } from './input-order/journal-newest-turn-tree'
import type { JournalKeyedMap, JournalKeyedSet } from './journal-keyed-storage'
import type {
  JournalInputEvidenceFacts,
  JournalSubmissionLinkFacts
} from './journal-input-facts-storage'
import type { JournalStateQueries } from './journal-state-queries'

// Expose named queries, so a SQL implementation cannot accidentally become a collection scan.
export type JournalInputPlaceStorage = Pick<
  JournalInputPlaceIndex,
  'setPosition' | 'delete' | 'isEmpty' | 'lastId' | 'successorId' | 'allPlaces' | 'orderedIds'
>

export type JournalTurnSourceStorage = {
  get: (itemId: string) => TurnSource | undefined
  set: (itemId: string, source: TurnSource) => void
  delete: (itemId: string) => void
  anchor: () => TurnSource | undefined
  winner: () => TurnSource | undefined
}

export type JournalNewestTurnStorage = {
  initializeFromItems: boolean
  sources: JournalTurnSourceStorage
  evidence: JournalKeyedMap<string, string>
  reports: JournalKeyedMap<string, number>
  /** Unknown settlement chronology holds failures until a later Resume. */
  boundary: number
}

export type JournalInputIndexStorage = {
  map: <K, V>(name: string, key?: string | number) => JournalKeyedMap<K, V>
  set: <T>(name: string, key?: string | number) => JournalKeyedSet<T>
  evidenceFacts: () => JournalInputEvidenceFacts
  linkFacts: () => JournalSubmissionLinkFacts
  place: (name: string, key?: string | number) => JournalInputPlaceStorage
  newestTurn: () => JournalNewestTurnStorage
}

export type JournalIndexStorageFactory = JournalInputIndexStorage & {
  stateQueries: () => JournalStateQueries
}
