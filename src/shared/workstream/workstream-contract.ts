import type { ExecutionHostId } from '../execution-host/execution-host'

export type WorkstreamId = string

export type WorkstreamRef = {
  paneKey?: string
  sessionId?: string
  runId?: string
  taskId?: string
  dispatchId?: string
  executionHostId?: ExecutionHostId
}

/** Prefer durable orchestration identities, then fall back to a session-scoped identity. */
export function workstreamIdFromRef(ref: WorkstreamRef): WorkstreamId {
  if (ref.runId) {
    return `run:${ref.runId}`
  }
  if (ref.taskId) {
    return `task:${ref.taskId}`
  }
  if (ref.dispatchId) {
    return `dispatch:${ref.dispatchId}`
  }
  if (ref.sessionId) {
    return `session:${ref.executionHostId ?? 'unknown'}:${ref.sessionId}`
  }
  if (ref.paneKey) {
    return `pane:${ref.executionHostId ?? 'unknown'}:${ref.paneKey}`
  }
  return 'workstream:unknown'
}
