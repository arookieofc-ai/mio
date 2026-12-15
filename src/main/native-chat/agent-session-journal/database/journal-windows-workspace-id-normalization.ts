import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { isNonNullObject } from '../../../../shared/validation/is-record'
import { normalizeWindowsDriveWorktreeId } from '../../../../shared/worktree/id'
import type Database from '../../../sqlite/sync-database'

type RecordUpdate = { sessionId: string; recordJson: string }
type ChatStateUpdate = { sessionId: string; workspaceId: string }

function parseRecordWithLocation(
  json: string
): { record: Record<string, unknown>; location: Record<string, unknown> } | null {
  try {
    const parsed: unknown = JSON.parse(json)
    if (!isNonNullObject(parsed) || !isNonNullObject(parsed.location)) {
      return null
    }
    return { record: parsed, location: parsed.location }
  } catch {
    return null
  }
}

function isLocalWorktreeLocation(location: Record<string, unknown>): boolean {
  return location.executionHostId === LOCAL_EXECUTION_HOST_ID && location.workspaceKind !== 'folder'
}

/**
 * Normalize legacy local Windows drive-path backslash workspace IDs (`repoId::D:\a\b` →
 * `repoId::D:/a/b`) in `agent_session_records` and `journal_chat_state`. Strictly leaves remote
 * execution hosts, folder workspaces, UNC/WSL paths, POSIX paths, and unreadable records
 * byte-identical. Idempotent: performs zero writes when no row needs normalization.
 */
export function normalizeLocalWindowsAgentSessionWorkspaceIds(
  db: Database.Database,
  inTransaction: (run: () => void) => void
): number {
  const recordUpdates: RecordUpdate[] = []
  const recordRows = db
    .prepare(
      `SELECT session_id, record_json FROM agent_session_records
       WHERE json_valid(record_json)
         AND json_extract(record_json, '$.location.executionHostId') = ?
         AND COALESCE(json_extract(record_json, '$.location.workspaceKind'), '') != 'folder'
         AND instr(COALESCE(json_extract(record_json, '$.location.workspaceId'), ''), '\\') > 0`
    )
    .all(LOCAL_EXECUTION_HOST_ID)

  for (const row of recordRows) {
    if (typeof row.session_id !== 'string' || typeof row.record_json !== 'string') {
      continue
    }
    const parsed = parseRecordWithLocation(row.record_json)
    if (!parsed || !isLocalWorktreeLocation(parsed.location)) {
      continue
    }
    const workspaceId = parsed.location.workspaceId
    if (typeof workspaceId !== 'string') {
      continue
    }
    const nextWorkspaceId = normalizeWindowsDriveWorktreeId(workspaceId)
    if (nextWorkspaceId === workspaceId) {
      continue
    }
    recordUpdates.push({
      sessionId: row.session_id,
      recordJson: JSON.stringify({
        ...parsed.record,
        location: { ...parsed.location, workspaceId: nextWorkspaceId }
      })
    })
  }

  const stateUpdates: ChatStateUpdate[] = []
  const stateRows = db
    .prepare(
      `SELECT c.session_id, c.workspace_id, r.record_json
       FROM journal_chat_state c
       LEFT JOIN agent_session_records r ON r.session_id = c.session_id
       WHERE instr(c.workspace_id, '\\') > 0`
    )
    .all()

  for (const row of stateRows) {
    if (typeof row.session_id !== 'string' || typeof row.workspace_id !== 'string') {
      continue
    }
    if (typeof row.record_json === 'string') {
      const parsed = parseRecordWithLocation(row.record_json)
      if (!parsed || !isLocalWorktreeLocation(parsed.location)) {
        continue
      }
    }
    const nextWorkspaceId = normalizeWindowsDriveWorktreeId(row.workspace_id)
    if (nextWorkspaceId === row.workspace_id) {
      continue
    }
    stateUpdates.push({ sessionId: row.session_id, workspaceId: nextWorkspaceId })
  }

  const totalUpdates = recordUpdates.length + stateUpdates.length
  if (totalUpdates === 0) {
    return 0
  }

  inTransaction(() => {
    const updateRecord = db.prepare(
      'UPDATE agent_session_records SET record_json = ? WHERE session_id = ?'
    )
    for (const entry of recordUpdates) {
      updateRecord.run(entry.recordJson, entry.sessionId)
    }
    const updateState = db.prepare(
      'UPDATE journal_chat_state SET workspace_id = ? WHERE session_id = ?'
    )
    for (const entry of stateUpdates) {
      updateState.run(entry.workspaceId, entry.sessionId)
    }
  })
  return totalUpdates
}
