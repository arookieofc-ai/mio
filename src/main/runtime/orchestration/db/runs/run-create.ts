import type { RunRow } from '../orchestration-records'
import { generateId } from '../generated-id'
import type { OrchestrationDb } from '../orchestration-db'
import type { MioSessionId } from '../../../../../shared/agent-session/identity/mio-session-address'
import { mailboxAddressOf } from '../../addressing/orchestration-caller-identity'

type RunCoordinatorParams = {
  objective: string
  coordinatorHandle: string | null
  coordinatorPaneKey: string | null
  /** The coordinator's bare Mio session id when it is a structured session; see mio-session-address. */
  coordinatorMioSessionId?: MioSessionId | null
}

export function createRun(this: OrchestrationDb, params: RunCoordinatorParams): RunRow {
  const id = generateId('run')
  this.db.exec('BEGIN IMMEDIATE')
  try {
    this.insertRunRow(id, params)
    this.db.exec('COMMIT')
  } catch (error) {
    this.db.exec('ROLLBACK')
    throw error
  }
  return this.getRun(id) as RunRow
}

/** Writes a Run bound to its coordinator inside the caller's transaction. */
export function insertRunRow(
  this: Pick<OrchestrationDb, 'db' | 'rememberRunCoordinatorHandle'>,
  id: string,
  params: RunCoordinatorParams
): void {
  const coordinator = {
    terminalHandle: params.coordinatorHandle,
    paneKey: params.coordinatorPaneKey,
    mioSessionId: params.coordinatorMioSessionId ?? null
  }
  this.db
    .prepare(
      `INSERT INTO runs (
         id, objective, coordinator_handle, coordinator_pane_key, coordinator_mio_session_id,
         coordinator_mio_session_id_generation, consumer_generation, legacy
       ) VALUES (?, ?, ?, ?, ?, 1, 1, 0)`
    )
    .run(
      id,
      params.objective,
      coordinator.terminalHandle,
      coordinator.paneKey,
      coordinator.mioSessionId
    )
  const address = mailboxAddressOf(coordinator)
  if (address !== null) {
    this.rememberRunCoordinatorHandle(id, address)
  }
}

export function runCreateMethods() {
  return {
    createRun,
    insertRunRow
  }
}

export type RunCreateMethods = ReturnType<typeof runCreateMethods>
