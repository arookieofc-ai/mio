import { getJournalInputOrder, setJournalInputOrder } from './journal-input-order-registry'
import { memoryJournalMap } from '../journal-memory-collections'
import type { JournalInputIndexStorage } from '../journal-index-storage'
import { memoryJournalInputIndexStorage } from '../journal-memory-input-index-storage'
import { JournalNewestTurn } from './journal-newest-turn'
import type { JournalReducerState } from '../projection/journal-reducer'
import type { JournalRow } from '../durable-rows/journal-row-schema'
import type { QueuedMessageRow } from '../queued-messages/queued-message-table'
import { JournalInputEvidence } from './journal-input-evidence'
import { LegacyQueueOrderReader } from './legacy-queue-order-reader'
import { JournalEchoClaimIndex } from './journal-echo-claim-index'

/** Maintains the inputs needed to replay and import saved journals. */
export class JournalInputOrder extends JournalInputEvidence {
  /** Present only while an old saved queue is being decoded and converted. */
  legacy: LegacyQueueOrderReader | undefined
  readonly newestTurn: JournalNewestTurn
  readonly echoClaims: JournalEchoClaimIndex

  constructor(
    state: JournalReducerState,
    indexes: JournalInputIndexStorage = memoryJournalInputIndexStorage
  ) {
    super(state, indexes)
    this.newestTurn = new JournalNewestTurn(state, indexes.newestTurn())
    this.echoClaims = new JournalEchoClaimIndex(this.evidenceFacts, indexes)
  }

  beforeRow(state: JournalReducerState, row: JournalRow): void {
    this.legacy?.beforeRow(state, row)
  }
  beginReconstruction(): void {
    this.legacy ??= new LegacyQueueOrderReader(this.state, journalInputOrder)
    this.legacy.beginReconstruction()
  }
  finishReconstruction(state: JournalReducerState): void {
    this.legacy?.finishReconstruction(state)
  }
  restore(state: JournalReducerState): void {
    this.legacy?.restore(state)
    for (const id of memoryJournalMap(state.submissions).keys()) {
      this.refresh(state, id)
    }
  }
  overlay(state: JournalReducerState, rows: readonly QueuedMessageRow[]): void {
    this.legacy?.overlay(state, rows)
  }

  queueChanged(
    state: JournalReducerState,
    prior: QueuedMessageRow | undefined,
    card: QueuedMessageRow
  ): void {
    this.legacy?.queueChanged(state, prior, card)
  }

  afterRow(state: JournalReducerState, row: JournalRow): void {
    this.newestTurn.afterRow(state, row)
    this.legacy?.afterRow(state, row)
    if (row.kind === 'submission' || row.kind === 'dispatch') {
      this.refresh(state, row.clientMessageId)
    } else if (row.kind === 'tombstone' && row.retireSubmission) {
      this.refreshItem(state, row.itemId)
    } else if (row.kind === 'item') {
      this.refreshItem(state, state.aliases.get(row.itemId) ?? row.itemId)
    } else if (row.kind === 'lifecycle-batch') {
      for (const mutation of row.mutations) {
        this.refreshItem(state, state.aliases.get(mutation.itemId) ?? mutation.itemId)
      }
    } else if (row.kind === 'queue') {
      const id = state.queue.cards.get(row.messageId)?.consumedAs
      if (id) {
        this.refresh(state, id)
      }
    }
  }

  /** Item folds report each write; the owner's own key map names the send it belongs to. */
  noteItem(state: JournalReducerState, itemId: string): void {
    this.echoClaims.noteItem(state, itemId, this.evidenceFacts.inputIds.get(itemId))
  }

  private refreshItem(state: JournalReducerState, itemId: string): void {
    const id = this.evidenceFacts.inputIds.get(itemId)
    if (id !== undefined) {
      this.refresh(state, id)
    }
  }

  private refresh(state: JournalReducerState, id: string): void {
    const entry = state.submissions.get(id)
    this.refreshInputEvidence(id, entry)
    this.echoClaims.refresh(state, id, entry)
    this.refreshLink(id)
  }
}

export function initializeJournalInputOrder(
  state: JournalReducerState,
  storage: JournalInputIndexStorage = memoryJournalInputIndexStorage
): JournalInputOrder {
  const owner = new JournalInputOrder(state, storage)
  setJournalInputOrder(state, owner)
  return owner
}

export function journalInputOrder(state: JournalReducerState): JournalInputOrder {
  return getJournalInputOrder(state) ?? initializeJournalInputOrder(state)
}
