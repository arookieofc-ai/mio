import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import {
  createAttentionEvent,
  type AttentionEvent,
  type AttentionEventSource,
  type AttentionEventState
} from '../../../../../shared/attention/attention-event-contract'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { workstreamIdFromRef } from '../../../../../shared/workstream/workstream-contract'
import type { AgentPaneThread } from '@/components/activity/threads/activity-thread-types'

const HOSTLESS_KEY = 'host:unknown'

export function attentionItemKey(item: {
  paneKey: string
  executionHostId?: ExecutionHostId
}): string {
  return `${item.executionHostId ?? HOSTLESS_KEY}\u0000${item.paneKey}`
}

export function orchestrationAttentionStatus(
  orchestration: AgentStatusOrchestrationContext | undefined
): AttentionEventState | null {
  if (!orchestration?.attention?.requiresAction) {
    return null
  }
  if (
    orchestration.attention.categories.some((category) =>
      ['failure', 'interruption', 'unverifiable', 'stale'].includes(category)
    )
  ) {
    return 'failed'
  }
  return 'needs-you'
}

export function orchestrationForActivityThread(
  thread: AgentPaneThread
): AgentStatusOrchestrationContext | undefined {
  return (
    thread.currentAgentEntry?.orchestration ??
    thread.paneEntry?.orchestration ??
    thread.latestEvent?.entry.orchestration
  )
}

export function attentionEventFor(args: {
  paneKey: string
  executionHostId?: ExecutionHostId
  status: AttentionEventState
  timestamp: number
  orchestration?: AgentStatusOrchestrationContext
}): AttentionEvent {
  const { paneKey, executionHostId, status, timestamp, orchestration } = args
  const source: AttentionEventSource = orchestration ? 'orchestration' : 'agent-turn'
  const sourceId = orchestration?.dispatchId ?? paneKey
  const workstreamId = workstreamIdFromRef({
    paneKey,
    sessionId: paneKey,
    runId: orchestration?.orchestrationRunId,
    taskId: orchestration?.taskId,
    dispatchId: orchestration?.dispatchId,
    executionHostId
  })
  const dedupeKey = orchestration
    ? `${executionHostId ?? HOSTLESS_KEY}\u0000dispatch:${orchestration.dispatchId}`
    : attentionItemKey({ paneKey, executionHostId })
  const sourceRevision = [
    timestamp,
    status,
    orchestration?.dispatchStatus ?? '',
    orchestration?.attention?.categories.join(',') ?? ''
  ].join(':')
  const optional: Partial<AttentionEvent> = {}
  if (executionHostId !== undefined) {
    optional.executionHostId = executionHostId
  }
  if (orchestration?.orchestrationRunId !== undefined) {
    optional.runId = orchestration.orchestrationRunId
  }
  if (orchestration?.taskId !== undefined) {
    optional.taskId = orchestration.taskId
  }
  if (orchestration?.dispatchId !== undefined) {
    optional.dispatchId = orchestration.dispatchId
  }
  if (!orchestration) {
    optional.sessionId = paneKey
  }
  return createAttentionEvent({
    source,
    sourceId,
    sourceRevision,
    dedupeKey,
    workstreamId,
    state: status,
    requiresAction:
      status === 'needs-you' ||
      status === 'failed' ||
      orchestration?.attention?.requiresAction === true,
    occurredAt: timestamp,
    updatedAt: timestamp,
    ...optional
  })
}
