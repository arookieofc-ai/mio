import { expect, it } from 'vitest'
import { createAttentionEvent } from '../../../../shared/attention/attention-event-contract'
import type { AttentionEventLedgerSnapshot } from '../../../../shared/attention/attention-event-ledger'
import { AttentionEventPersistence } from './attention-event-persistence'
import { getDefaultPersistedState } from '../../../../shared/mio-profiles/constants'
import type { DurableProfileStateMutation, StoreRuntimeState } from '../store-runtime-state'

function snapshot(): AttentionEventLedgerSnapshot {
  return {
    events: [
      createAttentionEvent({
        source: 'agent-turn',
        sourceId: 'pane-1',
        sourceRevision: '1',
        dedupeKey: 'local\u0000pane-1',
        workstreamId: 'session:local:pane-1',
        state: 'done',
        requiresAction: false,
        occurredAt: 1_000,
        updatedAt: 1_000,
        sessionId: 'pane-1'
      })
    ],
    acknowledgedAtByDedupeKey: {}
  }
}

function runtimeHarness() {
  const state = getDefaultPersistedState('D:/mio-test-home')
  delete state.attentionEventLedger
  const dirtyProfileStateDomains = new Set<string>()
  let fail = false
  const failure = new Error('write failed')
  const runtime: Pick<
    StoreRuntimeState,
    'state' | 'dirtyProfileStateDomains' | 'runDurableMutation'
  > = {
    state,
    dirtyProfileStateDomains,
    runDurableMutation: async <T>(mutate: () => DurableProfileStateMutation<T>): Promise<T> => {
      const mutation = mutate()
      if (fail) {
        mutation.rollback?.()
        throw failure
      }
      return mutation.value
    }
  }
  return { runtime, state, dirtyProfileStateDomains, failure, setFail: () => (fail = true) }
}

it('uses an empty ledger for an older profile and marks only the attention domain dirty', () => {
  const harness = runtimeHarness()
  const persistence = new AttentionEventPersistence(harness.runtime)

  expect(persistence.getAttentionEventLedger()).toEqual({
    events: [],
    acknowledgedAtByDedupeKey: {}
  })

  const next = snapshot()
  return persistence.setAttentionEventLedger(next).then(() => {
    expect(harness.state.attentionEventLedger).toEqual(next)
    expect(harness.dirtyProfileStateDomains).toEqual(new Set(['attentionEventLedger']))
  })
})

it('rolls back an in-memory state change when the durable write fails', async () => {
  const harness = runtimeHarness()
  const persistence = new AttentionEventPersistence(harness.runtime)
  const next = snapshot()
  await persistence.setAttentionEventLedger(next)
  harness.setFail()

  await expect(
    persistence.setAttentionEventLedger({ events: [], acknowledgedAtByDedupeKey: {} })
  ).rejects.toThrow(harness.failure)

  expect(persistence.getAttentionEventLedger()).toEqual(next)
})
