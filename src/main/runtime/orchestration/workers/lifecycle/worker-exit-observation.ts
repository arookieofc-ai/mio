import type { OrchestrationDb } from '../../db/orchestration-db'
import type { DispatchContextRow, WorkerDispatchRow } from '../../db/orchestration-records'
import { observeWorker, type WorkerGone } from '../turn-stops/worker-presence-report'
import type { WorkerTurnStopReportDeps } from '../turn-stops/worker-turn-stop-report'
import { isStructuredWorkerHandle } from '../../../../../shared/orchestration/workers/structured-worker-handle'
import {
  deriveWorkerOutputReferenceFromSavedState,
  releaseCommitFieldsFmiopturedArchive
} from '../archives/worker-output-archive'

type WorkerState = WorkerDispatchRow['state'] | undefined

/** The coordinator asked for a stop: the worker going away is what it asked for. */
export function isWorkerStopRequested(state: WorkerState): boolean {
  return state === 'stopping' || state === 'stop_unknown'
}

/** A start still being decided reports its own outcome; a stop the coordinator asked for is no news. */
export function isWorkerStartOrStopUndecided(state: WorkerState): boolean {
  return state === 'starting' || state === 'start_unknown' || isWorkerStopRequested(state)
}

export type TerminalWorkerExit = {
  handle: string
  paneKey: string | undefined
  /** The ended process; another one in the same pane is another worker life. */
  processIncarnation: string | null
  error: string
  options: Parameters<OrchestrationDb['failDispatch']>[2]
  processExited: boolean
  /** True only when OS/host/provider confirmed process death (never synthetic failed-stop exits). */
  processDeathCertified?: boolean
  gone: Omit<WorkerGone, 'from'>
}

/** A terminal worker ended or was lost: its Dispatch fails, and the coordinator hears so in the same
 *  transaction. Returns whether the surface had an active Dispatch. */
export function observeTerminalWorkerExit(
  db: OrchestrationDb,
  runtimeId: string,
  exit: TerminalWorkerExit,
  deps: WorkerTurnStopReportDeps
): boolean {
  // Pane identity survives handle reminting.
  const dispatch = db.getActiveDispatchForTerminal(exit.handle, exit.paneKey)
  if (!dispatch) {
    return false
  }
  observeWorkerEnd(
    db,
    runtimeId,
    dispatch,
    { ...exit, fence: exit.processIncarnation ?? exit.handle, from: exit.handle },
    deps
  )
  if (exit.processExited && exit.processDeathCertified === true && exit.processIncarnation) {
    releaseExitedStoppedOrAbandonedWorkerTerminal(db, exit.processIncarnation, deps.notify)
  }
  return true
}

function releaseExitedStoppedOrAbandonedWorkerTerminal(
  db: OrchestrationDb,
  processIncarnation: string,
  notify: WorkerTurnStopReportDeps['notify']
): void {
  const resource = db.getWorkerTerminalResourceByProcessIncarnation?.(processIncarnation)
  if (
    !resource ||
    resource.ownership_state !== 'owned' ||
    isStructuredWorkerHandle(resource.terminal_handle) ||
    !(
      resource.release_state === 'not_requested' ||
      (resource.release_state === 'retained' && resource.retained_reason === 'user_requested')
    )
  ) {
    return
  }
  const owner = db.getWorkerDispatch?.(resource.owner_dispatch_id)
  if (owner?.state !== 'stopped' && owner?.state !== 'abandoned') {
    return
  }
  const settled = db.settleDeadWorkerTerminalRelease?.({
    requestingDispatchId: resource.owner_dispatch_id,
    resourceId: resource.id,
    processIncarnation,
    expected: resource,
    output: (current) =>
      releaseCommitFieldsFmiopturedArchive(
        deriveWorkerOutputReferenceFromSavedState({ resource: current })
      )
  })
  if (settled?.disposition === 'released') {
    notify(`dispatch:${resource.owner_dispatch_id}`, 'status')
  }
}

export type WorkerEnd = Pick<TerminalWorkerExit, 'error' | 'options' | 'processExited' | 'gone'> & {
  /** The process or provider that ended. */
  fence: string
  from: string
}

/** A worker that ended without its coordinator asking: its Dispatch fails, and the coordinator
 *  hears so in the same transaction. A stop the coordinator asked for settles quietly. */
export function observeWorkerEnd(
  db: OrchestrationDb,
  runtimeId: string,
  dispatch: DispatchContextRow,
  end: WorkerEnd,
  deps: WorkerTurnStopReportDeps
): void {
  // Only this runtime's in-flight stop claims the outcome; durable stopping rows from a crashed runtime cannot absorb later failures.
  const state = db.getWorkerDispatch?.(dispatch.id)
  if (state?.state === 'stopping' && state.runtime_epoch === runtimeId) {
    if (end.processExited) {
      db.settleWorkerStop(dispatch.id)
    }
    return
  }
  // A stop asked for earlier (unconfirmed, or by a runtime before a restart) settles the Dispatch as failed, but sends no mail.
  if (isWorkerStopRequested(state?.state)) {
    db.failDispatch(dispatch.id, end.error, end.options)
    return
  }
  observeWorker(
    db,
    { kind: 'local', dispatch },
    {
      presence: 'gone',
      fence: end.fence,
      legacyStopKey: 'gone',
      gone: { from: end.from, ...end.gone },
      settle: () => {
        const settled = db.failDispatch(dispatch.id, end.error, end.options)?.status
        return settled === 'failed' || settled === 'circuit_broken' ? settled : undefined
      }
    },
    deps
  )
}

/** A paired server's worker has no local Dispatch; any exit it did not report reaches the Run home through the stop relay. */
export function observeRemoteWorkerExit(
  db: OrchestrationDb,
  exit: Pick<TerminalWorkerExit, 'handle' | 'processIncarnation' | 'gone'> & { paneKey: string },
  deps: WorkerTurnStopReportDeps
): void {
  const attachment = db.findActiveRemoteAttachmentForPane(exit.paneKey)
  // The coordinator's own worker-stop closes the terminal before it settles the attachment.
  if (
    !attachment ||
    isWorkerStopRequested(attachment.state) ||
    !db.isRemoteAttachmentProcessCurrent({
      dispatchId: attachment.dispatch_id,
      paneKey: exit.paneKey,
      processIncarnation: exit.processIncarnation
    })
  ) {
    return
  }
  observeWorker(
    db,
    { kind: 'remote', attachment },
    {
      presence: 'gone',
      fence: exit.processIncarnation ?? exit.handle,
      legacyStopKey: 'gone',
      gone: { from: exit.handle, ...exit.gone }
    },
    deps
  )
}
