import {
  AGENT_DELIVERY_STATES,
  DELIVERY_EVIDENCE_KINDS,
  type AgentDeliveryProjection,
  type DeliveryEvidence
} from '../../../../../shared/agent-delivery/agent-delivery-contract'
import {
  ATTENTION_EVENT_SOURCES,
  ATTENTION_EVENT_STATES,
  type AttentionEvent
} from '../../../../../shared/attention/attention-event-contract'
import type { AttentionEventLedgerSnapshot } from '../../../../../shared/attention/attention-event-ledger'
import type { AttentionEventStorePersistence } from '../../../../../shared/attention/attention-event-store'
import { RuntimeBackedAttentionEventStore } from './attention-runtime-store'

const STORAGE_KEY = ['mio', 'attention', 'events', 'v1'].join('.')

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string')
}

function isNumberRecord(value: unknown): value is Record<string, number> {
  return isRecord(value) && Object.values(value).every(isFiniteNumber)
}

function isOneOf<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === 'string' && values.some((candidate) => candidate === value)
}

function hasOptionalString(record: Record<string, unknown>, key: string): boolean {
  return record[key] === undefined || typeof record[key] === 'string'
}

function isDeliveryEvidence(value: unknown): value is DeliveryEvidence {
  if (!isRecord(value)) {
    return false
  }
  return (
    typeof value.id === 'string' &&
    isOneOf(value.kind, DELIVERY_EVIDENCE_KINDS) &&
    typeof value.passed === 'boolean' &&
    isFiniteNumber(value.observedAt) &&
    typeof value.summary === 'string' &&
    hasOptionalString(value, 'executionHostId')
  )
}

function isDeliveryProjection(value: unknown): value is AgentDeliveryProjection {
  if (!isRecord(value)) {
    return false
  }
  return (
    isOneOf(value.state, AGENT_DELIVERY_STATES) &&
    Array.isArray(value.evidence) &&
    value.evidence.every(isDeliveryEvidence) &&
    (value.checkedAt === undefined || isFiniteNumber(value.checkedAt)) &&
    (value.retryCount === undefined || isFiniteNumber(value.retryCount))
  )
}

function isAttentionEvent(value: unknown): value is AttentionEvent {
  if (!isRecord(value)) {
    return false
  }
  return (
    typeof value.eventId === 'string' &&
    isOneOf(value.source, ATTENTION_EVENT_SOURCES) &&
    typeof value.sourceId === 'string' &&
    typeof value.sourceRevision === 'string' &&
    typeof value.dedupeKey === 'string' &&
    typeof value.workstreamId === 'string' &&
    isOneOf(value.state, ATTENTION_EVENT_STATES) &&
    typeof value.requiresAction === 'boolean' &&
    isFiniteNumber(value.occurredAt) &&
    isFiniteNumber(value.updatedAt) &&
    hasOptionalString(value, 'executionHostId') &&
    hasOptionalString(value, 'sessionId') &&
    hasOptionalString(value, 'runId') &&
    hasOptionalString(value, 'taskId') &&
    hasOptionalString(value, 'dispatchId') &&
    (value.delivery === undefined || isDeliveryProjection(value.delivery))
  )
}

function isAttentionEventLedgerSnapshot(value: unknown): value is AttentionEventLedgerSnapshot {
  if (!isRecord(value) || !Array.isArray(value.events)) {
    return false
  }
  return (
    value.events.every(isAttentionEvent) &&
    isNumberRecord(value.acknowledgedAtByDedupeKey) &&
    (value.acknowledgedSourceRevisionByDedupeKey === undefined ||
      isStringRecord(value.acknowledgedSourceRevisionByDedupeKey))
  )
}

function parseSnapshot(raw: string | null): AttentionEventLedgerSnapshot | null {
  if (!raw) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    return isAttentionEventLedgerSnapshot(value) ? value : null
  } catch {
    return null
  }
}

export function createAttentionEventPersistence(
  storage: Storage | null = defaultStorage()
): AttentionEventStorePersistence {
  return {
    load: () => {
      if (!storage) {
        return null
      }
      try {
        return parseSnapshot(storage.getItem(STORAGE_KEY))
      } catch {
        return null
      }
    },
    save: (snapshot) => {
      if (!storage) {
        return
      }
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
      } catch {
        // The inbox remains usable for this session when browser storage is unavailable.
      }
    }
  }
}

let sharedAttentionEventStore: RuntimeBackedAttentionEventStore | undefined

export function getAttentionEventStore(): RuntimeBackedAttentionEventStore {
  if (!sharedAttentionEventStore) {
    sharedAttentionEventStore = new RuntimeBackedAttentionEventStore(
      createAttentionEventPersistence()
    )
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key === STORAGE_KEY) {
          sharedAttentionEventStore?.reload()
          void sharedAttentionEventStore?.hydrateKnownRuntimeTargets()
        }
      })
    }
  }
  return sharedAttentionEventStore
}

export function refreshAttentionEventStoreForRuntime(environmentId: string): void {
  getAttentionEventStore().refreshForRuntime(environmentId)
}
