import { pipelineStartRefusal } from './pipeline-execution'
import type { TaskRow } from '../orchestration-records'
import type { OrchestrationDb } from '../orchestration-db'
import { taskNotStartableError } from '../../coordinator/dispatch/task-dispatch-refusal'
import {
  getLiveRemotePlacement,
  retireRemotePlacement
} from '../remote-owned/remote-placement-hold'
import {
  getRemoteDispatch,
  isRemoteAttemptSettledForRetry
} from '../remote-owned/remote-dispatch-records'

/**
 * The one claim every start of a Task passes, inside its caller's write transaction: a start here,
 * or a start placed on a paired server (`onServer`). While a start is being placed on a server, its
 * reservation is the Task's claim and every other start is refused.
 */
export function claimTaskForStart(
  db: OrchestrationDb,
  task: TaskRow,
  start: { retryOf?: string; onServer?: string; retriesAttemptHere?: boolean }
): { priorFailures: number } {
  const refusal = pipelineStartRefusal(db, task)
  if (refusal) {
    throw taskNotStartableError(db, refusal, task)
  }
  const placement = getLiveRemotePlacement(db, task.id)
  if (placement?.state === 'reserved') {
    throw taskNotStartableError(
      db,
      `Task ${task.id} is ${task.status}; only a ready Task can start.`,
      task
    )
  }
  if (db.listGates({ taskId: task.id }).some((gate) => gate.status === 'pending')) {
    throw taskNotStartableError(
      db,
      `Task ${task.id} has a pending decision gate; it cannot start until that gate is answered.`,
      task,
      start.retryOf
    )
  }
  // A retry of an attempt that ran here is checked as a retry here, wherever it is placed.
  if (start.onServer !== undefined && !start.retriesAttemptHere) {
    // The server checks the rest of the retry chain on its own attempt; here it must be the Task's latest.
    if (
      start.retryOf !== undefined &&
      (placement?.environment_id !== start.onServer ||
        placement.dispatch_id !== start.retryOf ||
        !['failed', 'blocked'].includes(task.status))
    ) {
      throw taskNotStartableError(
        db,
        `Task ${task.id} cannot retry from Dispatch ${start.retryOf}.`,
        task,
        start.retryOf
      )
    }
    if (start.retryOf === undefined) {
      requireReadyTask(db, task)
    }
    return { priorFailures: 0 }
  }
  let priorFailures = 0
  const remotePrior =
    start.retryOf && placement?.dispatch_id === start.retryOf
      ? getRemoteDispatch(db, start.retryOf)
      : undefined
  if (remotePrior) {
    // The Task's latest attempt ran on a paired server: a retry here follows it by the same rule.
    if (
      !isRemoteAttemptSettledForRetry(remotePrior) ||
      !['failed', 'blocked'].includes(task.status)
    ) {
      throw taskNotStartableError(
        db,
        `Task ${task.id} cannot retry from Dispatch ${start.retryOf}.`,
        task,
        start.retryOf
      )
    }
  } else if (start.retryOf) {
    const prior = db.getDispatchContextById(start.retryOf)
    const priorWorker = db.getWorkerDispatch(start.retryOf)
    const latest = db.getDispatchContext(task.id)
    if (prior?.task_id === task.id && prior.status === 'circuit_broken') {
      throw taskNotStartableError(
        db,
        `Task ${task.id} failed ${prior.failure_count} times, so Mio will not retry it again (last error: ${prior.last_failure ?? 'unknown'}). Report the failure to the user instead of retrying.`,
        task,
        start.retryOf,
        prior.failure_count
      )
    }
    // Context-only Dispatches have no worker row; read settlement from the Dispatch itself.
    const priorSettled = priorWorker
      ? ['failed', 'stopped', 'abandoned'].includes(priorWorker.state)
      : prior?.status === 'failed'
    if (
      !prior ||
      prior.task_id !== task.id ||
      latest?.id !== prior.id ||
      // A later attempt on a paired server, not the local one named, is the Task's latest.
      placement?.dispatch_id != null ||
      !priorSettled ||
      // Resolving the last decision gate returns a settled attempt's task to ready.
      !['failed', 'blocked', 'ready'].includes(task.status)
    ) {
      throw taskNotStartableError(
        db,
        `Task ${task.id} cannot retry from Dispatch ${start.retryOf}.`,
        task,
        start.retryOf
      )
    }
    // Only a retry chain inherits failures; a fresh start after a worker exit keeps its own count.
    priorFailures = prior.failure_count
  } else {
    requireReadyTask(db, task)
  }
  retireRemotePlacement(db, task.id)
  return { priorFailures }
}

function requireReadyTask(db: OrchestrationDb, task: TaskRow): void {
  if (task.status !== 'ready') {
    throw taskNotStartableError(
      db,
      `Task ${task.id} is ${task.status}; only a ready Task can start.`,
      task
    )
  }
}
