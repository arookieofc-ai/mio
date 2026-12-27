import type { AgentDeliveryProjection } from '../agent-delivery/agent-delivery-contract'
import type { ExecutionHostId } from '../execution-host/execution-host'
import type { WorkstreamId } from '../workstream/workstream-contract'

export const ATTENTION_EVENT_SOURCES = ['agent-turn', 'orchestration'] as const
export type AttentionEventSource = (typeof ATTENTION_EVENT_SOURCES)[number]

export const ATTENTION_EVENT_STATES = ['needs-you', 'working', 'failed', 'done'] as const
export type AttentionEventState = (typeof ATTENTION_EVENT_STATES)[number]

export type AttentionEvent = {
  eventId: string
  source: AttentionEventSource
  sourceId: string
  sourceRevision: string
  dedupeKey: string
  workstreamId: WorkstreamId
  state: AttentionEventState
  requiresAction: boolean
  occurredAt: number
  updatedAt: number
  executionHostId?: ExecutionHostId
  sessionId?: string
  runId?: string
  taskId?: string
  dispatchId?: string
  delivery?: AgentDeliveryProjection
}

export type AttentionEventDraft = Omit<AttentionEvent, 'eventId'>

export function attentionEventId(
  event: Pick<AttentionEventDraft, 'source' | 'sourceId' | 'sourceRevision' | 'executionHostId'>
): string {
  return [
    event.executionHostId ?? 'local',
    event.source,
    event.sourceId,
    event.sourceRevision
  ].join('\u0000')
}

export function createAttentionEvent(draft: AttentionEventDraft): AttentionEvent {
  return { ...draft, eventId: attentionEventId(draft) }
}

/** Keep one current event per workstream identity while allowing source revisions to advance. */
export function mergeAttentionEvents(events: readonly AttentionEvent[]): AttentionEvent[] {
  const byDedupeKey = new Map<string, AttentionEvent>()
  for (const event of events) {
    const existing = byDedupeKey.get(event.dedupeKey)
    if (
      existing === undefined ||
      event.updatedAt > existing.updatedAt ||
      (event.updatedAt === existing.updatedAt && event.sourceRevision > existing.sourceRevision)
    ) {
      byDedupeKey.set(event.dedupeKey, event)
    }
  }
  return [...byDedupeKey.values()]
}
