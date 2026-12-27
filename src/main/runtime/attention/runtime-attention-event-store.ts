import type { AttentionEvent } from '../../../shared/attention/attention-event-contract'
import {
  AttentionEventLedger,
  type AttentionEventLedgerSnapshot
} from '../../../shared/attention/attention-event-ledger'
import type { RuntimeStore } from '../construction/runtime-store-contract'

export type RuntimeAttentionEventListener = () => void

type AttentionMutationResult<T> = {
  changed: boolean
  previous: AttentionEventLedgerSnapshot
  value: T
}

const EMPTY_ATTENTION_EVENT_LEDGER: AttentionEventLedgerSnapshot = {
  events: [],
  acknowledgedAtByDedupeKey: {}
}

/** Host-scoped attention state with serialized durable mutations and change notifications. */
export class RuntimeAttentionEventStore {
  private readonly ledger = new AttentionEventLedger()
  private readonly listeners = new Set<RuntimeAttentionEventListener>()
  private writeTail: Promise<void> = Promise.resolve()

  constructor(
    private readonly store: Pick<
      RuntimeStore,
      'getAttentionEventLedger' | 'setAttentionEventLedger'
    > | null,
    private readonly onChanged: () => void
  ) {
    this.ledger.restore(store?.getAttentionEventLedger?.() ?? EMPTY_ATTENTION_EVENT_LEDGER)
  }

  getSnapshot(): AttentionEventLedgerSnapshot {
    return this.ledger.snapshot()
  }

  subscribe(listener: RuntimeAttentionEventListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  ingest(event: AttentionEvent): Promise<AttentionEvent> {
    return this.enqueueMutation(() => {
      const previous = this.ledger.snapshot()
      const existing = this.ledger.get(event.dedupeKey)
      const current = this.ledger.upsert(event)
      return {
        previous,
        value: current,
        changed: current !== existing
      }
    })
  }

  ingestMany(events: readonly AttentionEvent[]): Promise<AttentionEventLedgerSnapshot> {
    return this.enqueueMutation(() => {
      const previous = this.ledger.snapshot()
      let changed = false
      for (const event of events) {
        const existing = this.ledger.get(event.dedupeKey)
        const current = this.ledger.upsert(event)
        changed ||= current !== existing
      }
      return { previous, value: this.ledger.snapshot(), changed }
    })
  }

  acknowledge(
    dedupeKey: string,
    acknowledgedAt: number,
    sourceRevision?: string
  ): Promise<AttentionEventLedgerSnapshot> {
    return this.enqueueMutation(() => {
      const previous = this.ledger.snapshot()
      const previousAt = this.ledger.acknowledgedAt(dedupeKey)
      const previousRevision = this.ledger.acknowledgedSourceRevision(dedupeKey)
      if (acknowledgedAt <= previousAt && sourceRevision === previousRevision) {
        return { previous, value: previous, changed: false }
      }
      this.ledger.acknowledge(dedupeKey, acknowledgedAt, sourceRevision)
      return { previous, value: this.ledger.snapshot(), changed: true }
    })
  }

  unacknowledge(dedupeKey: string): Promise<AttentionEventLedgerSnapshot> {
    return this.enqueueMutation(() => {
      const previous = this.ledger.snapshot()
      const changed = this.ledger.unacknowledge(dedupeKey)
      return {
        previous,
        value: this.ledger.snapshot(),
        changed
      }
    })
  }

  private enqueueMutation<T>(mutate: () => AttentionMutationResult<T>): Promise<T> {
    const operation = this.writeTail.then(
      () => this.runMutation(mutate),
      () => this.runMutation(mutate)
    )
    this.writeTail = operation.then(
      () => undefined,
      () => undefined
    )
    return operation
  }

  private async runMutation<T>(mutate: () => AttentionMutationResult<T>): Promise<T> {
    const result = mutate()
    if (!result.changed) {
      return result.value
    }
    try {
      await this.store?.setAttentionEventLedger?.(this.ledger.snapshot())
    } catch (error) {
      this.ledger.restore(result.previous)
      throw error
    }
    this.onChanged()
    for (const listener of this.listeners) {
      listener()
    }
    return result.value
  }
}
