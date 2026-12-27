import type { AttentionEvent } from './attention-event-contract'

export type AttentionEventLedgerSnapshot = {
  events: AttentionEvent[]
  acknowledgedAtByDedupeKey: Record<string, number>
  acknowledgedSourceRevisionByDedupeKey?: Record<string, string>
}

/** In-memory event ledger used by projections; the snapshot shape is ready for durable storage. */
export class AttentionEventLedger {
  private readonly events = new Map<string, AttentionEvent>()
  private readonly acknowledgedAtByDedupeKey = new Map<string, number>()
  private readonly acknowledgedSourceRevisionByDedupeKey = new Map<string, string>()

  upsert(event: AttentionEvent): AttentionEvent {
    const existing = this.events.get(event.dedupeKey)
    if (
      existing === undefined ||
      event.updatedAt > existing.updatedAt ||
      (event.updatedAt === existing.updatedAt && event.sourceRevision > existing.sourceRevision)
    ) {
      this.events.set(event.dedupeKey, event)
    }
    return this.events.get(event.dedupeKey)!
  }

  upsertMany(events: readonly AttentionEvent[]): void {
    for (const event of events) {
      this.upsert(event)
    }
  }

  get(dedupeKey: string): AttentionEvent | undefined {
    return this.events.get(dedupeKey)
  }

  acknowledge(dedupeKey: string, acknowledgedAt: number, sourceRevision?: string): void {
    const previous = this.acknowledgedAtByDedupeKey.get(dedupeKey) ?? 0
    const previousRevision = this.acknowledgedSourceRevisionByDedupeKey.get(dedupeKey)
    if (acknowledgedAt > previous || sourceRevision !== previousRevision) {
      this.acknowledgedAtByDedupeKey.set(dedupeKey, acknowledgedAt)
      if (sourceRevision !== undefined) {
        this.acknowledgedSourceRevisionByDedupeKey.set(dedupeKey, sourceRevision)
      } else {
        this.acknowledgedSourceRevisionByDedupeKey.delete(dedupeKey)
      }
    }
  }

  unacknowledge(dedupeKey: string): boolean {
    const deleted = this.acknowledgedAtByDedupeKey.delete(dedupeKey)
    this.acknowledgedSourceRevisionByDedupeKey.delete(dedupeKey)
    return deleted
  }

  acknowledgedAt(dedupeKey: string): number {
    return this.acknowledgedAtByDedupeKey.get(dedupeKey) ?? 0
  }

  acknowledgedSourceRevision(dedupeKey: string): string | undefined {
    return this.acknowledgedSourceRevisionByDedupeKey.get(dedupeKey)
  }

  isAcknowledged(event: AttentionEvent): boolean {
    const acknowledgedAt = this.acknowledgedAtByDedupeKey.get(event.dedupeKey) ?? 0
    const acknowledgedRevision = this.acknowledgedSourceRevisionByDedupeKey.get(event.dedupeKey)
    return acknowledgedRevision === undefined
      ? acknowledgedAt >= event.updatedAt
      : acknowledgedRevision === event.sourceRevision && acknowledgedAt >= event.updatedAt
  }

  list(): AttentionEvent[] {
    return [...this.events.values()]
  }

  snapshot(): AttentionEventLedgerSnapshot {
    const acknowledgedSourceRevisionByDedupeKey = Object.fromEntries(
      this.acknowledgedSourceRevisionByDedupeKey
    )
    return {
      events: this.list(),
      acknowledgedAtByDedupeKey: Object.fromEntries(this.acknowledgedAtByDedupeKey),
      ...(Object.keys(acknowledgedSourceRevisionByDedupeKey).length > 0
        ? { acknowledgedSourceRevisionByDedupeKey }
        : {})
    }
  }

  restore(snapshot: AttentionEventLedgerSnapshot): void {
    this.events.clear()
    this.acknowledgedAtByDedupeKey.clear()
    this.acknowledgedSourceRevisionByDedupeKey.clear()
    this.upsertMany(snapshot.events)
    for (const [dedupeKey, acknowledgedAt] of Object.entries(snapshot.acknowledgedAtByDedupeKey)) {
      this.acknowledge(
        dedupeKey,
        acknowledgedAt,
        snapshot.acknowledgedSourceRevisionByDedupeKey?.[dedupeKey]
      )
    }
  }
}
