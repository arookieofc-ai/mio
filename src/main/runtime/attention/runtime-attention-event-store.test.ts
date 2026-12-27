import { expect, it } from 'vitest'
import { AttentionEventLedger } from '../../../shared/attention/attention-event-ledger'
import {
  createAttentionEvent,
  type AttentionEvent
} from '../../../shared/attention/attention-event-contract'
import type { AttentionEventLedgerSnapshot } from '../../../shared/attention/attention-event-ledger'
import { RuntimeAttentionEventStore } from './runtime-attention-event-store'

function event(overrides: Partial<AttentionEvent> = {}): AttentionEvent {
  const draft = {
    source: 'agent-turn' as const,
    sourceId: 'pane-1',
    sourceRevision: '1',
    dedupeKey: 'local\u0000pane-1',
    workstreamId: 'session:local:pane-1',
    state: 'done' as const,
    requiresAction: false,
    occurredAt: 1_000,
    updatedAt: 1_000,
    sessionId: 'pane-1',
    ...overrides
  }
  return createAttentionEvent(draft)
}

function snapshot(): AttentionEventLedgerSnapshot {
  return { events: [], acknowledgedAtByDedupeKey: {} }
}

function durableStore(
  options: {
    initial?: AttentionEventLedgerSnapshot
    set?: (next: AttentionEventLedgerSnapshot) => Promise<void>
  } = {}
) {
  let current = options.initial ?? snapshot()
  const writes: AttentionEventLedgerSnapshot[] = []
  return {
    writes,
    getAttentionEventLedger: () => current,
    setAttentionEventLedger: async (next: AttentionEventLedgerSnapshot) => {
      writes.push(next)
      if (options.set) {
        await options.set(next)
      }
      current = next
    }
  }
}

it('ingests duplicate events idempotently and keeps the latest snapshot', async () => {
  const persistence = durableStore()
  let changes = 0
  const store = new RuntimeAttentionEventStore(persistence, () => {
    changes += 1
  })
  const first = event()

  await store.ingest(first)
  await store.ingest(first)

  expect(persistence.writes).toHaveLength(1)
  expect(store.getSnapshot().events).toEqual([first])
  expect(changes).toBe(1)
})

it('serializes writes so later mutations observe earlier durable state', async () => {
  const firstWriteStarted = Promise.withResolvers<void>()
  const releaseFirstWrite = Promise.withResolvers<void>()
  const persistence = durableStore({
    set: async () => {
      if (persistence.writes.length === 1) {
        firstWriteStarted.resolve()
        await releaseFirstWrite.promise
      }
    }
  })
  const store = new RuntimeAttentionEventStore(persistence, () => {})
  const first = store.ingest(event())
  await firstWriteStarted.promise
  const second = store.ingest(event({ sourceId: 'pane-2', dedupeKey: 'local\u0000pane-2' }))

  expect(persistence.writes).toHaveLength(1)
  releaseFirstWrite.resolve()
  await Promise.all([first, second])

  expect(persistence.writes).toHaveLength(2)
  expect(persistence.writes[0]?.events).toHaveLength(1)
  expect(persistence.writes[1]?.events).toHaveLength(2)
})

it('rolls back the ledger when durable persistence fails', async () => {
  const failure = new Error('write failed')
  const persistence = durableStore({
    set: async () => {
      throw failure
    }
  })
  let changes = 0
  const store = new RuntimeAttentionEventStore(persistence, () => {
    changes += 1
  })

  await expect(store.ingest(event())).rejects.toThrow(failure)

  expect(store.getSnapshot()).toEqual(snapshot())
  expect(changes).toBe(0)
})

it('keeps acknowledgements revision-aware and returns the newest unacknowledged snapshot', async () => {
  const store = new RuntimeAttentionEventStore(durableStore(), () => {})
  const first = event()
  await store.ingest(first)
  await store.acknowledge(first.dedupeKey, 2_000, first.sourceRevision)

  const changed = event({ sourceRevision: '2', updatedAt: 2_100 })
  await store.ingest(changed)
  const ledger = new AttentionEventLedger()
  ledger.restore(store.getSnapshot())
  expect(ledger.isAcknowledged(changed)).toBe(false)

  const unacknowledged = await store.unacknowledge(first.dedupeKey)
  expect(unacknowledged.acknowledgedAtByDedupeKey).toEqual({})
  expect(unacknowledged.acknowledgedSourceRevisionByDedupeKey).toBeUndefined()
})

it('operates in memory when the runtime store is unavailable', async () => {
  const store = new RuntimeAttentionEventStore(null, () => {})
  const first = event()

  await store.ingest(first)

  expect(store.getSnapshot().events).toEqual([first])
})
