import type { AttentionEvent } from '../../../../../shared/attention/attention-event-contract'
import type { AttentionEventLedgerSnapshot } from '../../../../../shared/attention/attention-event-ledger'
import {
  AttentionEventStore,
  type AttentionEventStorePersistence
} from '../../../../../shared/attention/attention-event-store'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { isLocalProxyRuntimeEnvironmentId } from '../../../../../shared/execution-host/local-proxy-runtime-environment'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  attentionTargetForEvent,
  mergeRuntimeAttentionSnapshot,
  runtimeTargetKey
} from './attention-runtime-snapshot'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'

const RUNTIME_ATTENTION_TIMEOUT_MS = 10_000

function runtimeTransportAvailable(target: RuntimeClientTarget): boolean {
  if (typeof window === 'undefined' || !window.api) {
    return false
  }
  return target.kind === 'local'
    ? typeof window.api.runtime?.call === 'function'
    : typeof window.api.runtimeEnvironments?.call === 'function'
}

type RuntimeAttentionSnapshot = AttentionEventLedgerSnapshot

export class RuntimeBackedAttentionEventStore extends AttentionEventStore {
  private readonly runtimeVersions = new Map<string, number>()
  private readonly hydrationTokens = new Map<string, number>()
  private readonly runtimeWriteTails = new Map<string, Promise<void>>()

  constructor(persistence: AttentionEventStorePersistence) {
    super(persistence)
    void this.hydrateKnownRuntimeTargets()
  }

  override ingest(event: AttentionEvent): AttentionEvent {
    const previous = this.snapshot().events.find(
      (candidate) => candidate.dedupeKey === event.dedupeKey
    )
    const current = super.ingest(event)
    if (current === event && current !== previous) {
      this.syncIngest(event)
    }
    return current
  }

  override ingestMany(events: readonly AttentionEvent[]): void {
    const previous = new Map(
      this.snapshot().events.map((event) => [event.dedupeKey, event] as const)
    )
    super.ingestMany(events)
    const current = new Map(
      this.snapshot().events.map((event) => [event.dedupeKey, event] as const)
    )
    for (const [dedupeKey, event] of current) {
      if (previous.get(dedupeKey) !== event) {
        this.syncIngest(event)
      }
    }
  }

  override acknowledge(event: AttentionEvent, acknowledgedAt = Date.now()): void {
    const previous = this.snapshot()
    const effectiveAcknowledgedAt = Math.max(acknowledgedAt, event.updatedAt)
    super.acknowledge(event, acknowledgedAt)
    if (acknowledgementChanged(previous, this.snapshot(), event.dedupeKey)) {
      this.syncAcknowledge(event, event.dedupeKey, effectiveAcknowledgedAt, event.sourceRevision)
    }
  }

  override unacknowledge(event: AttentionEvent): void {
    const previous = this.snapshot()
    super.unacknowledge(event)
    if (acknowledgementChanged(previous, this.snapshot(), event.dedupeKey)) {
      this.syncUnacknowledge(event)
    }
  }

  override acknowledgeDedupeKey(
    dedupeKey: string,
    acknowledgedAt: number,
    sourceRevision?: string
  ): void {
    const previous = this.snapshot()
    super.acknowledgeDedupeKey(dedupeKey, acknowledgedAt, sourceRevision)
    if (!acknowledgementChanged(previous, this.snapshot(), dedupeKey)) {
      return
    }
    const event = previous.events.find((candidate) => candidate.dedupeKey === dedupeKey)
    if (event) {
      this.syncAcknowledge(event, dedupeKey, acknowledgedAt, sourceRevision)
    }
  }

  override acknowledgeBySessionId(sessionId: string, acknowledgedAt = Date.now()): void {
    const previous = this.snapshot()
    const affectedEvents = previous.events.filter((event) => event.sessionId === sessionId)
    super.acknowledgeBySessionId(sessionId, acknowledgedAt)
    const next = this.snapshot()
    for (const event of affectedEvents) {
      if (acknowledgementChanged(previous, next, event.dedupeKey)) {
        this.syncAcknowledge(
          event,
          event.dedupeKey,
          Math.max(acknowledgedAt, event.updatedAt),
          event.sourceRevision
        )
      }
    }
  }

  refreshForRuntime(environmentId: string): void {
    const target = isLocalProxyRuntimeEnvironmentId(environmentId)
      ? { kind: 'local' as const }
      : runtimeTargetForOwnerEnvironment(environmentId)
    void this.hydrateRuntimeTarget(target)
  }

  async hydrateKnownRuntimeTargets(): Promise<void> {
    const targets = new Map<string, RuntimeClientTarget>()
    const localTarget = { kind: 'local' as const }
    targets.set(runtimeTargetKey(localTarget), localTarget)
    for (const event of this.snapshot().events) {
      const target = attentionTargetForEvent(event)
      if (target) {
        targets.set(runtimeTargetKey(target), target)
      }
    }
    await Promise.all([...targets.values()].map((target) => this.hydrateRuntimeTarget(target)))
  }

  private syncIngest(event: AttentionEvent): void {
    const target = attentionTargetForEvent(event)
    if (!target || !runtimeTransportAvailable(target)) {
      return
    }
    this.bumpRuntimeVersion(target)
    this.enqueueRuntimeWrite(target, async () => {
      await callRuntimeRpc<AttentionEvent>(
        target,
        'attention.ingest',
        { event },
        { timeoutMs: RUNTIME_ATTENTION_TIMEOUT_MS, wake: true }
      )
    })
  }

  private syncAcknowledge(
    event: AttentionEvent,
    dedupeKey: string,
    acknowledgedAt: number,
    sourceRevision?: string
  ): void {
    const target = attentionTargetForEvent(event)
    if (!target || !runtimeTransportAvailable(target)) {
      return
    }
    const version = this.bumpRuntimeVersion(target)
    this.enqueueRuntimeWrite(target, async () => {
      const snapshot = await callRuntimeRpc<RuntimeAttentionSnapshot>(
        target,
        'attention.acknowledge',
        { dedupeKey, acknowledgedAt, sourceRevision },
        { timeoutMs: RUNTIME_ATTENTION_TIMEOUT_MS, wake: true }
      )
      if (this.runtimeVersion(target) === version) {
        this.applyRuntimeSnapshot(target, snapshot)
      }
    })
  }

  private syncUnacknowledge(event: AttentionEvent): void {
    const target = attentionTargetForEvent(event)
    if (!target || !runtimeTransportAvailable(target)) {
      return
    }
    const version = this.bumpRuntimeVersion(target)
    this.enqueueRuntimeWrite(target, async () => {
      const snapshot = await callRuntimeRpc<RuntimeAttentionSnapshot>(
        target,
        'attention.unacknowledge',
        { dedupeKey: event.dedupeKey },
        { timeoutMs: RUNTIME_ATTENTION_TIMEOUT_MS, wake: true }
      )
      if (this.runtimeVersion(target) === version) {
        this.applyRuntimeSnapshot(target, snapshot)
      }
    })
  }

  private async hydrateRuntimeTarget(target: RuntimeClientTarget): Promise<void> {
    if (!runtimeTransportAvailable(target)) {
      return
    }
    const key = runtimeTargetKey(target)
    const token = (this.hydrationTokens.get(key) ?? 0) + 1
    this.hydrationTokens.set(key, token)
    const version = this.runtimeVersion(target)
    try {
      const snapshot = await callRuntimeRpc<RuntimeAttentionSnapshot>(
        target,
        'attention.getSnapshot',
        undefined,
        { timeoutMs: RUNTIME_ATTENTION_TIMEOUT_MS, background: true, wake: false }
      )
      if (this.hydrationTokens.get(key) !== token || this.runtimeVersion(target) !== version) {
        return
      }
      this.applyRuntimeSnapshot(target, snapshot)
    } catch {
      // The local persistence remains the fallback while a runtime is unavailable.
    }
  }

  private applyRuntimeSnapshot(
    target: RuntimeClientTarget,
    snapshot: AttentionEventLedgerSnapshot
  ): void {
    super.restore(mergeRuntimeAttentionSnapshot(this.snapshot(), snapshot, target))
  }

  private runtimeVersion(target: RuntimeClientTarget): number {
    return this.runtimeVersions.get(runtimeTargetKey(target)) ?? 0
  }

  private bumpRuntimeVersion(target: RuntimeClientTarget): number {
    const next = this.runtimeVersion(target) + 1
    this.runtimeVersions.set(runtimeTargetKey(target), next)
    return next
  }

  private enqueueRuntimeWrite(target: RuntimeClientTarget, operation: () => Promise<void>): void {
    const key = runtimeTargetKey(target)
    const previous = this.runtimeWriteTails.get(key) ?? Promise.resolve()
    const next = previous
      .catch(() => undefined)
      .then(operation)
      .catch(() => undefined)
    this.runtimeWriteTails.set(key, next)
    void next.finally(() => {
      if (this.runtimeWriteTails.get(key) === next) {
        this.runtimeWriteTails.delete(key)
      }
    })
  }
}

function acknowledgementChanged(
  previous: AttentionEventLedgerSnapshot,
  next: AttentionEventLedgerSnapshot,
  dedupeKey: string
): boolean {
  return (
    previous.acknowledgedAtByDedupeKey[dedupeKey] !== next.acknowledgedAtByDedupeKey[dedupeKey] ||
    previous.acknowledgedSourceRevisionByDedupeKey?.[dedupeKey] !==
      next.acknowledgedSourceRevisionByDedupeKey?.[dedupeKey]
  )
}
