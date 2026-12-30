import type { AttentionEventLedgerSnapshot } from '../../../../shared/attention/attention-event-ledger'
import type { StoreRuntimeState } from '../store-runtime-state'

const attentionEventPersistenceContext = Symbol('AttentionEventPersistence')

type AttentionEventPersistenceRuntime = Pick<
  StoreRuntimeState,
  'dirtyProfileStateDomains' | 'runDurableMutation' | 'state'
>

type AttentionEventPersistenceContext = {
  runtime: AttentionEventPersistenceRuntime
}

const EMPTY_ATTENTION_EVENT_LEDGER: AttentionEventLedgerSnapshot = {
  events: [],
  acknowledgedAtByDedupeKey: {}
}

export class AttentionEventPersistence {
  readonly [attentionEventPersistenceContext]: AttentionEventPersistenceContext

  constructor(runtime: AttentionEventPersistenceRuntime) {
    this[attentionEventPersistenceContext] = { runtime }
  }

  getAttentionEventLedger(): AttentionEventLedgerSnapshot {
    const snapshot = this[attentionEventPersistenceContext].runtime.state.attentionEventLedger
    return cloneSnapshot(snapshot ?? EMPTY_ATTENTION_EVENT_LEDGER)
  }

  setAttentionEventLedger(snapshot: AttentionEventLedgerSnapshot): Promise<void> {
    const context = this[attentionEventPersistenceContext]
    const next = cloneSnapshot(snapshot)
    return context.runtime.runDurableMutation(() => {
      const previous = context.runtime.state.attentionEventLedger
      if (snapshotsEqual(previous ?? EMPTY_ATTENTION_EVENT_LEDGER, next)) {
        return { value: undefined, persist: false }
      }
      context.runtime.state.attentionEventLedger = next
      context.runtime.dirtyProfileStateDomains?.add('attentionEventLedger')
      return {
        value: undefined,
        rollback: () => {
          if (context.runtime.state.attentionEventLedger === next) {
            if (previous === undefined) {
              delete context.runtime.state.attentionEventLedger
            } else {
              context.runtime.state.attentionEventLedger = previous
            }
          }
        }
      }
    })
  }
}

function cloneSnapshot(snapshot: AttentionEventLedgerSnapshot): AttentionEventLedgerSnapshot {
  return {
    events: snapshot.events.map((event) => ({
      ...event,
      ...(event.delivery
        ? {
            delivery: {
              ...event.delivery,
              evidence: event.delivery.evidence.map((evidence) => ({ ...evidence }))
            }
          }
        : {})
    })),
    acknowledgedAtByDedupeKey: { ...snapshot.acknowledgedAtByDedupeKey },
    ...(snapshot.acknowledgedSourceRevisionByDedupeKey
      ? {
          acknowledgedSourceRevisionByDedupeKey: {
            ...snapshot.acknowledgedSourceRevisionByDedupeKey
          }
        }
      : {})
  }
}

function snapshotsEqual(
  left: AttentionEventLedgerSnapshot,
  right: AttentionEventLedgerSnapshot
): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}
