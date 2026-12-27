import type { AttentionEvent } from '../../../shared/attention/attention-event-contract'
import type { AttentionEventLedgerSnapshot } from '../../../shared/attention/attention-event-ledger'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import { RuntimeAttentionEventStore } from './runtime-attention-event-store'

export type RuntimeAttentionCommandSurface = {
  getAttentionEventLedger(): AttentionEventLedgerSnapshot
  ingestAttentionEvent(event: AttentionEvent): Promise<AttentionEvent>
  ingestAttentionEvents(events: readonly AttentionEvent[]): Promise<AttentionEventLedgerSnapshot>
  acknowledgeAttentionEvent(
    dedupeKey: string,
    acknowledgedAt: number,
    sourceRevision?: string
  ): Promise<AttentionEventLedgerSnapshot>
  unacknowledgeAttentionEvent(dedupeKey: string): Promise<AttentionEventLedgerSnapshot>
}

type RuntimeAttentionCommandSurfaceDependencies = {
  store: RuntimeStore | null
  onChanged: () => void
}

export function createRuntimeAttentionCommandSurface(
  dependencies: RuntimeAttentionCommandSurfaceDependencies
): RuntimeAttentionCommandSurface {
  const attentionEventStore = new RuntimeAttentionEventStore(
    dependencies.store,
    dependencies.onChanged
  )
  return {
    getAttentionEventLedger: () => attentionEventStore.getSnapshot(),
    ingestAttentionEvent: (event) => attentionEventStore.ingest(event),
    ingestAttentionEvents: (events) => attentionEventStore.ingestMany(events),
    acknowledgeAttentionEvent: (dedupeKey, acknowledgedAt, sourceRevision) =>
      attentionEventStore.acknowledge(dedupeKey, acknowledgedAt, sourceRevision),
    unacknowledgeAttentionEvent: (dedupeKey) => attentionEventStore.unacknowledge(dedupeKey)
  }
}

export function installRuntimeAttentionCommandSurface(
  target: RuntimeAttentionCommandSurface,
  store: RuntimeStore | null,
  emitClientEvent: (event: { type: 'attentionChanged' }) => void
): void {
  Object.assign(
    target,
    createRuntimeAttentionCommandSurface({
      store,
      onChanged: () => emitClientEvent({ type: 'attentionChanged' })
    })
  )
}
