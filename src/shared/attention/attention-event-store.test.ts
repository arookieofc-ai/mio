import { expect, it } from 'vitest'
import { createAttentionEvent } from './attention-event-contract'
import { AttentionEventStore, type AttentionEventStorePersistence } from './attention-event-store'
import type { AttentionEventLedgerSnapshot } from './attention-event-ledger'

function event(overrides: Partial<ReturnType<typeof createAttentionEvent>> = {}) {
  return createAttentionEvent({
    source: 'agent-turn',
    sourceId: 'pane-1',
    sourceRevision: '1',
    dedupeKey: 'local\\u0000pane-1',
    workstreamId: 'session:local:pane-1',
    state: 'done',
    requiresAction: false,
    occurredAt: 1_000,
    updatedAt: 1_000,
    sessionId: 'pane-1',
    ...overrides
  })
}

function persistence(initial: AttentionEventLedgerSnapshot | null = null): {
  persistence: AttentionEventStorePersistence
  snapshots: AttentionEventLedgerSnapshot[]
} {
  const snapshots: AttentionEventLedgerSnapshot[] = []
  let current = initial
  return {
    snapshots,
    persistence: {
      load: () => current,
      save: (snapshot) => {
        current = snapshot
        snapshots.push(snapshot)
      }
    }
  }
}

it('persists a source revision once and restores acknowledgement across instances', () => {
  const first = persistence()
  const store = new AttentionEventStore(first.persistence)
  const firstEvent = event()

  store.ingest(firstEvent)
  store.ingest(firstEvent)
  store.acknowledge(firstEvent, 2_000)

  expect(first.snapshots).toHaveLength(2)
  const restored = new AttentionEventStore(first.persistence)
  expect(restored.isAcknowledged(firstEvent)).toBe(true)
})

it('keeps one visible event for repeated revisions and reopens a changed revision', () => {
  const store = new AttentionEventStore()
  const firstEvent = event()
  store.ingestMany(Array.from({ length: 10 }, () => firstEvent))
  store.acknowledge(firstEvent, 2_000)

  const changedRevision = event({ sourceRevision: '2', updatedAt: firstEvent.updatedAt })
  store.ingest(changedRevision)

  expect(store.snapshot().events).toHaveLength(1)
  expect(store.snapshot().events[0]?.sourceRevision).toBe('2')
  expect(store.isAcknowledged(changedRevision)).toBe(false)
})

it('acknowledges every event on the same session without touching another session', () => {
  const store = new AttentionEventStore()
  const sameSession = event({ sourceRevision: '1', sessionId: 'pane-1' })
  const otherSession = event({
    sourceRevision: '2',
    sourceId: 'pane-2',
    dedupeKey: 'local\\u0000pane-2',
    workstreamId: 'session:local:pane-2',
    sessionId: 'pane-2'
  })
  store.ingestMany([sameSession, otherSession])

  store.acknowledgeBySessionId('pane-1', 2_000)

  expect(store.isAcknowledged(sameSession)).toBe(true)
  expect(store.isAcknowledged(otherSession)).toBe(false)
})
