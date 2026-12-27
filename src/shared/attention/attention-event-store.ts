import type { AttentionEvent } from './attention-event-contract'
import { AttentionEventLedger, type AttentionEventLedgerSnapshot } from './attention-event-ledger'

export type AttentionEventStorePersistence = {
  load: () => AttentionEventLedgerSnapshot | null
  save: (snapshot: AttentionEventLedgerSnapshot) => void
}

export type AttentionEventStoreListener = () => void

/** Durable event identity and acknowledgement state shared by Inbox surfaces. */
export class AttentionEventStore {
  private readonly ledger = new AttentionEventLedger()
  private readonly listeners = new Set<AttentionEventStoreListener>()

  constructor(private readonly persistence?: AttentionEventStorePersistence) {
    this.restoreFromPersistence()
  }

  ingest(event: AttentionEvent): AttentionEvent {
    const previous = this.ledger.get(event.dedupeKey)
    const current = this.ledger.upsert(event)
    if (current !== previous) {
      this.persistAndNotify()
    }
    return current
  }

  ingestMany(events: readonly AttentionEvent[]): void {
    let changed = false
    for (const event of events) {
      const previous = this.ledger.get(event.dedupeKey)
      const current = this.ledger.upsert(event)
      changed ||= current !== previous
    }
    if (changed) {
      this.persistAndNotify()
    }
  }

  acknowledge(event: AttentionEvent, acknowledgedAt = Date.now()): void {
    this.acknowledgeDedupeKey(
      event.dedupeKey,
      Math.max(acknowledgedAt, event.updatedAt),
      event.sourceRevision
    )
  }

  unacknowledge(event: AttentionEvent): void {
    if (this.ledger.unacknowledge(event.dedupeKey)) {
      this.persistAndNotify()
    }
  }

  acknowledgeDedupeKey(dedupeKey: string, acknowledgedAt: number, sourceRevision?: string): void {
    if (
      acknowledgedAt <= this.ledger.acknowledgedAt(dedupeKey) &&
      sourceRevision === this.ledger.acknowledgedSourceRevision(dedupeKey)
    ) {
      return
    }
    this.ledger.acknowledge(dedupeKey, acknowledgedAt, sourceRevision)
    this.persistAndNotify()
  }

  acknowledgeBySessionId(sessionId: string, acknowledgedAt = Date.now()): void {
    let changed = false
    for (const event of this.ledger.list()) {
      if (event.sessionId !== sessionId) {
        continue
      }
      if (
        acknowledgedAt <= this.ledger.acknowledgedAt(event.dedupeKey) &&
        event.sourceRevision === this.ledger.acknowledgedSourceRevision(event.dedupeKey)
      ) {
        continue
      }
      this.ledger.acknowledge(
        event.dedupeKey,
        Math.max(acknowledgedAt, event.updatedAt),
        event.sourceRevision
      )
      changed = true
    }
    if (changed) {
      this.persistAndNotify()
    }
  }

  isAcknowledged(event: AttentionEvent): boolean {
    return this.ledger.isAcknowledged(event)
  }

  snapshot(): AttentionEventLedgerSnapshot {
    return this.ledger.snapshot()
  }

  restore(snapshot: AttentionEventLedgerSnapshot): void {
    const previous = this.ledger.snapshot()
    this.ledger.restore(snapshot)
    if (!snapshotsEqual(previous, this.ledger.snapshot())) {
      this.notify()
    }
  }

  reload(): void {
    this.restore(this.persistence?.load() ?? { events: [], acknowledgedAtByDedupeKey: {} })
  }

  subscribe(listener: AttentionEventStoreListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private persistAndNotify(): void {
    this.persist()
    this.notify()
  }

  private persist(): void {
    this.persistence?.save(this.ledger.snapshot())
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }

  private restoreFromPersistence(): void {
    const snapshot = this.persistence?.load()
    this.ledger.restore(snapshot ?? { events: [], acknowledgedAtByDedupeKey: {} })
  }
}

function snapshotsEqual(
  left: AttentionEventLedgerSnapshot,
  right: AttentionEventLedgerSnapshot
): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}
