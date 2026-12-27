import type { AttentionEvent } from '../../../../../shared/attention/attention-event-contract'
import type { AttentionEventLedgerSnapshot } from '../../../../../shared/attention/attention-event-ledger'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { isLocalProxyRuntimeEnvironmentId } from '../../../../../shared/execution-host/local-proxy-runtime-environment'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'

export function attentionTargetForEvent(event: AttentionEvent): RuntimeClientTarget | null {
  const parsed = parseExecutionHostId(event.executionHostId ?? LOCAL_EXECUTION_HOST_ID)
  if (!parsed) {
    return null
  }
  if (parsed.kind === 'local') {
    return { kind: 'local' }
  }
  if (parsed.kind === 'runtime') {
    return isLocalProxyRuntimeEnvironmentId(parsed.environmentId)
      ? { kind: 'local' }
      : runtimeTargetForOwnerEnvironment(parsed.environmentId)
  }
  return null
}

export function runtimeTargetKey(target: RuntimeClientTarget): string {
  return target.kind === 'local' ? 'local' : `environment:${target.environmentId}`
}

function eventBelongsToTarget(event: AttentionEvent, target: RuntimeClientTarget): boolean {
  const eventTarget = attentionTargetForEvent(event)
  return eventTarget !== null && runtimeTargetKey(eventTarget) === runtimeTargetKey(target)
}

function isNewerEvent(candidate: AttentionEvent, current: AttentionEvent): boolean {
  return (
    candidate.updatedAt > current.updatedAt ||
    (candidate.updatedAt === current.updatedAt &&
      candidate.sourceRevision >= current.sourceRevision)
  )
}

export function mergeRuntimeAttentionSnapshot(
  current: AttentionEventLedgerSnapshot,
  incoming: AttentionEventLedgerSnapshot,
  target: RuntimeClientTarget
): AttentionEventLedgerSnapshot {
  const currentTargetEvents = current.events.filter((event) => eventBelongsToTarget(event, target))
  const incomingTargetEvents = incoming.events.filter((event) =>
    eventBelongsToTarget(event, target)
  )
  const incomingByDedupeKey = new Map(
    incomingTargetEvents.map((event) => [event.dedupeKey, event] as const)
  )
  const mergedTargetEvents = new Map<string, { event: AttentionEvent; incoming: boolean }>()

  for (const event of currentTargetEvents) {
    mergedTargetEvents.set(event.dedupeKey, { event, incoming: false })
  }
  for (const event of incomingTargetEvents) {
    const existing = mergedTargetEvents.get(event.dedupeKey)
    if (!existing || isNewerEvent(event, existing.event)) {
      mergedTargetEvents.set(event.dedupeKey, { event, incoming: true })
    }
  }

  const currentEventsByDedupeKey = new Map(
    currentTargetEvents.map((event) => [event.dedupeKey, event] as const)
  )
  const nextAcknowledgedAtByDedupeKey: Record<string, number> = {}
  const nextAcknowledgedSourceRevisionByDedupeKey: Record<string, string> = {}

  const copyAcknowledgement = (dedupeKey: string, snapshot: AttentionEventLedgerSnapshot): void => {
    const acknowledgedAt = snapshot.acknowledgedAtByDedupeKey[dedupeKey]
    if (acknowledgedAt === undefined) {
      return
    }
    nextAcknowledgedAtByDedupeKey[dedupeKey] = acknowledgedAt
    const sourceRevision = snapshot.acknowledgedSourceRevisionByDedupeKey?.[dedupeKey]
    if (sourceRevision !== undefined) {
      nextAcknowledgedSourceRevisionByDedupeKey[dedupeKey] = sourceRevision
    }
  }

  for (const [dedupeKey, acknowledgedAt] of Object.entries(current.acknowledgedAtByDedupeKey)) {
    const event = current.events.find((candidate) => candidate.dedupeKey === dedupeKey)
    if (!event || !eventBelongsToTarget(event, target)) {
      nextAcknowledgedAtByDedupeKey[dedupeKey] = acknowledgedAt
      const sourceRevision = current.acknowledgedSourceRevisionByDedupeKey?.[dedupeKey]
      if (sourceRevision !== undefined) {
        nextAcknowledgedSourceRevisionByDedupeKey[dedupeKey] = sourceRevision
      }
    }
  }

  for (const [dedupeKey, selected] of mergedTargetEvents) {
    const incomingEvent = incomingByDedupeKey.get(dedupeKey)
    if (!incomingEvent || !selected.incoming) {
      copyAcknowledgement(dedupeKey, current)
      continue
    }
    copyAcknowledgement(dedupeKey, incoming)
  }

  for (const dedupeKey of Object.keys(incoming.acknowledgedAtByDedupeKey)) {
    if (!incomingByDedupeKey.has(dedupeKey) && !currentEventsByDedupeKey.has(dedupeKey)) {
      copyAcknowledgement(dedupeKey, incoming)
    }
  }

  return {
    events: [
      ...current.events.filter((event) => !eventBelongsToTarget(event, target)),
      ...[...mergedTargetEvents.values()].map(({ event }) => event)
    ],
    acknowledgedAtByDedupeKey: nextAcknowledgedAtByDedupeKey,
    ...(Object.keys(nextAcknowledgedSourceRevisionByDedupeKey).length > 0
      ? { acknowledgedSourceRevisionByDedupeKey: nextAcknowledgedSourceRevisionByDedupeKey }
      : {})
  }
}
