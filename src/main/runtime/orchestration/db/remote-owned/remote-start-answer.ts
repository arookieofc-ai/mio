import type { OrchestrationDb } from '../orchestration-db'
import { OrchestrationError } from '../../orchestration-error'
import { getOpenRemoteRunLink, type RemoteRunLinkRow } from './remote-run-links'
import {
  isRemoteDispatchTerminal,
  recordRemoteDispatchState,
  type RemoteDispatchRow
} from './remote-dispatch-records'
import {
  adoptRemoteAttempt,
  getRemotePlacement,
  noteRemoteRunLinkPeerRun
} from './remote-placements'
import {
  beginLifecycleWriteTransaction,
  commitLifecycleWriteTransaction,
  rollbackLifecycleWriteTransaction
} from '../lifecycle-transition'

/** `task_settled_here` for a Task settled from the server's own failed-start answer: only the
 *  server's unobserved-prompt correction may still change it. */
export const ANSWERED_HERE = 3

/** What a server's answer to a start says, for the Task this Mio placed there. */
export type RemoteStartAnswer = {
  taskId: string
  peerRunId?: string
  /** The Task the answer names, which must be `taskId`. */
  answeredTaskId?: string
  agent?: string | null
  /** A failed start's error, when the answer proves the start failed. */
  failure?: string
}

/**
 * The rest of a start's answer, inside recordRemoteStart's transaction once it adopted the Dispatch.
 * An answer for another Run or Task confirms nothing, so it is refused and rolls the adoption back.
 * A failed start's answer is the server's word too, so its attempt settles here as its queue would,
 * even if that queue never comes home.
 */
export function settleRemoteStartAnswer(
  db: OrchestrationDb,
  link: RemoteRunLinkRow,
  adopted: RemoteDispatchRow,
  params: RemoteStartAnswer
): RemoteDispatchRow {
  const otherRun = params.peerRunId && link.peer_run_id && params.peerRunId !== link.peer_run_id
  if (otherRun || (params.answeredTaskId && params.answeredTaskId !== params.taskId)) {
    throw new OrchestrationError(
      'invalid_argument',
      `The server answered for ${otherRun ? `Run ${params.peerRunId}` : `Task ${params.answeredTaskId}`}, not the one this Mio placed there, so its answer confirms nothing here.`
    )
  }
  if (params.failure === undefined) {
    return adopted
  }
  const failure = params.failure
  // A terminal state the queue already brought is as new as this answer, or newer: it stands.
  const record = isRemoteDispatchTerminal(adopted)
    ? adopted
    : recordRemoteDispatchState(db, adopted.dispatch_id, {
        status: 'failed',
        worker_state: 'failed',
        last_failure: failure,
        agent: params.agent ?? null
      })
  // The queue's Task half, for a Task still dispatched to this attempt: one settled or blocked
  // here, or since started again, keeps that. Marked answered, so the queue's copy of this result
  // cannot settle it again over a later edit here.
  if (record.task_settled_here || db.getTask(params.taskId)?.status !== 'dispatched') {
    return record
  }
  const settled = db.settleRemoteAttemptResult({
    taskId: params.taskId,
    dispatchId: record.dispatch_id,
    outcome: 'failed',
    result: failure,
    correctedUnobservedPrompt: false
  })
  if (settled.action !== 'settled') {
    return record
  }
  db.db
    .prepare('UPDATE remote_dispatches SET task_settled_here = ? WHERE dispatch_id = ?')
    .run(ANSWERED_HERE, record.dispatch_id)
  return { ...record, task_settled_here: ANSWERED_HERE }
}

/**
 * The server confirmed it runs `dispatchId` for the Task (launch, then record). Recorded only while
 * the link is still open and the Task is still placed there, so a late answer after a reset records
 * nothing. Identity only, unless the answer proves the start failed there: then its attempt settles
 * here too, in this one transaction, as its queue would.
 */
export function recordRemoteStart(
  db: OrchestrationDb,
  params: RemoteStartAnswer & {
    conversationId: string
    dispatchId: string
    requestKey: string
    /** The workspace the server's answer says the start created. */
    worktreeId?: string | null
  }
): RemoteDispatchRow | undefined {
  const transaction = beginLifecycleWriteTransaction(db.db, 'record_remote_start')
  try {
    const link = getOpenRemoteRunLink(db, params.conversationId)
    const placement = getRemotePlacement(db, params.taskId)
    const ours =
      placement?.conversation_id === params.conversationId &&
      (placement.request_key === params.requestKey || placement.dispatch_id === params.dispatchId)
    const adopted = link && ours ? adoptRemoteAttempt(db, link, params) : undefined
    const record = link && adopted ? settleRemoteStartAnswer(db, link, adopted, params) : undefined
    if (record && params.peerRunId) {
      noteRemoteRunLinkPeerRun(db, params.conversationId, params.peerRunId)
    }
    commitLifecycleWriteTransaction(db.db, transaction)
    if (record) {
      db.crewChanges.notify()
    }
    return record
  } catch (error) {
    rollbackLifecycleWriteTransaction(db.db, transaction)
    throw error
  }
}
