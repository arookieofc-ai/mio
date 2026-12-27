import { expect, it } from 'vitest'
import { createAttentionEvent } from './attention-event-contract'
import { AttentionEventLedger } from './attention-event-ledger'

const baseEvent = createAttentionEvent({
  source: 'agent-turn',
  sourceId: 'pane-1',
  sourceRevision: '1',
  dedupeKey: 'local\\u0000pane-1',
  workstreamId: 'session:local:pane-1',
  state: 'done',
  requiresAction: false,
  occurredAt: 1_000,
  updatedAt: 1_000,
  executionHostId: 'local',
  sessionId: 'pane-1'
})

it('keeps one event when a source revision is replayed repeatedly', () => {
  const ledger = new AttentionEventLedger()
  for (let attempt = 0; attempt < 10; attempt += 1) {
    ledger.upsert(baseEvent)
  }

  expect(ledger.list()).toEqual([baseEvent])
})

it('replaces an older revision and restores acknowledgement state', () => {
  const ledger = new AttentionEventLedger()
  ledger.upsert(baseEvent)
  ledger.upsert({
    ...baseEvent,
    eventId: `${baseEvent.eventId}-2`,
    sourceRevision: '2',
    state: 'needs-you',
    requiresAction: true,
    updatedAt: 2_000
  })
  ledger.acknowledge(baseEvent.dedupeKey, 2_500)

  const restored = new AttentionEventLedger()
  restored.restore(ledger.snapshot())

  expect(restored.list()).toMatchObject([
    { dedupeKey: baseEvent.dedupeKey, sourceRevision: '2', state: 'needs-you' }
  ])
  expect(restored.isAcknowledged(restored.list()[0]!)).toBe(true)
})
