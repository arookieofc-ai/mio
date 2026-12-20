import type { OrchestrationDb } from '../db/orchestration-db'
import { currentRunCoordinatorMioSessionIdSql } from '../db/runs/run-coordinator-mio-session'
import { isStructuredWorkerHandle } from '../../../../shared/orchestration/workers/structured-worker-handle'
import { structuredWorkerIdentities } from '../terminal-authority/structured-sessions/structured-worker-identity'
import {
  createCanonicalSessionResolver,
  type AgentSessionRecordReader
} from '../addressing/session-lineage/structured-session-lineage'

type SessionParentRow = {
  session: string
  creator_session: string | null
  coordinator_session: string | null
}

type SessionSubagentRow = SessionParentRow & {
  assignee_handle: string | null
  creator_handle: string | null
  coordinator_handle: string | null
}

/** Latest Dispatch per session plus its parent sessions, reconstructing the durable creator-first lineage the live projection composes. */
export function readSessionWorkerParentLineage(
  db: OrchestrationDb,
  sessions: readonly string[]
): Map<string, string> {
  if (sessions.length === 0) {
    return new Map()
  }
  const result = db.db
    .prepare(
      `SELECT requested.value AS session, d.creator_mio_session_id AS creator_session,
        (SELECT ${currentRunCoordinatorMioSessionIdSql('r')} FROM runs r WHERE r.id = d.run_id AND r.legacy = 0) AS coordinator_session
        FROM json_each(?) requested
        JOIN dispatch_contexts d ON d.assignee_mio_session_id = requested.value
          AND d.rowid = (SELECT MAX(rowid) FROM dispatch_contexts WHERE assignee_mio_session_id = requested.value)`
    )
    .all(JSON.stringify(sessions))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: schema-owned query selecting exactly these columns.
  const rows = result as unknown as SessionParentRow[]
  const parents = new Map<string, string>()
  const recordRows = (sourceRows: readonly SessionParentRow[]) => {
    for (const row of sourceRows) {
      if (parents.has(row.session)) {
        continue
      }
      // Why creator-first: the live composition nests under the creating chat before the coordinator.
      const parent =
        row.creator_session && row.creator_session !== row.session
          ? row.creator_session
          : row.coordinator_session && row.coordinator_session !== row.session
            ? row.coordinator_session
            : null
      if (parent) {
        parents.set(row.session, parent)
      }
    }
  }
  recordRows(rows)
  // Remote-owned workers live on a paired host while their parent dispatch is recorded here.
  const unresolved = sessions.filter((session) => !parents.has(session))
  if (unresolved.length > 0) {
    const remoteResult = db.db
      .prepare(
        `SELECT requested.value AS session, rd.creator_mio_session_id AS creator_session,
          (SELECT ${currentRunCoordinatorMioSessionIdSql('r')} FROM runs r WHERE r.id = rd.run_id AND r.legacy = 0) AS coordinator_session
          FROM json_each(?) requested
          JOIN remote_dispatches rd ON rd.conversation_id = requested.value
            AND rd.rowid = (SELECT MAX(rowid) FROM remote_dispatches WHERE conversation_id = requested.value)`
      )
      .all(JSON.stringify(unresolved))
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: schema-owned query selecting exactly these columns.
    recordRows(remoteResult as unknown as SessionParentRow[])
  }
  return parents
}

/** Open and retained chats can be absent from the recent history page. */
export function readSessionParents(
  db: OrchestrationDb | null,
  records: AgentSessionRecordReader | null,
  sessionIds: readonly string[]
): Record<string, string> {
  if (!db) {
    return {}
  }
  const resolve = createCanonicalSessionResolver(records)
  const requested = new Set(sessionIds)
  const candidates = new Set(requested)
  for (const id of candidates) {
    for (const previous of records?.listClearedFrom?.(id) ?? []) {
      candidates.add(previous)
    }
  }
  const lineage = readSessionWorkerParentLineage(db, [...candidates])
  const parents = new Map<string, string>()
  for (const id of candidates) {
    const parent = lineage.get(id)
    if (!parent) {
      continue
    }
    const childId = resolve(id)
    const parentId = resolve(parent)
    if (requested.has(childId) && childId !== parentId && !parents.has(childId)) {
      parents.set(childId, parentId)
    }
  }
  return Object.fromEntries(parents)
}

function dispatchRowBelongsToSubagent(row: SessionSubagentRow): boolean {
  if (isStructuredWorkerHandle(row.assignee_handle)) {
    return true
  }
  if (row.creator_session) {
    if (row.creator_session !== row.session) {
      return true
    }
  } else if (row.creator_handle && row.creator_handle !== row.assignee_handle) {
    return true
  }
  if (row.coordinator_session) {
    if (row.coordinator_session !== row.session) {
      return true
    }
  } else if (row.coordinator_handle && row.coordinator_handle !== row.assignee_handle) {
    return true
  }
  return false
}

/** Authoritative subagent/worker classification for structured sessions, including in-flight starts before DB binding and settled workers past presentation TTL. */
export function readSubagentSessionIds(
  db: OrchestrationDb | null,
  records: AgentSessionRecordReader | null,
  sessionIds: readonly string[]
): Set<string> {
  const subagents = new Set<string>()
  if (sessionIds.length === 0) {
    return subagents
  }
  const resolve = createCanonicalSessionResolver(records)
  const requested = new Set(sessionIds)
  const candidates = new Set(requested)
  for (const id of candidates) {
    for (const previous of records?.listClearedFrom?.(id) ?? []) {
      candidates.add(previous)
    }
  }
  for (const id of candidates) {
    if (structuredWorkerIdentities.getBySessionId(id) !== null) {
      const canonical = resolve(id)
      if (requested.has(canonical)) {
        subagents.add(canonical)
      }
    }
  }
  if (!db) {
    return subagents
  }
  const unresolved = [...candidates].filter((id) => !subagents.has(resolve(id)))
  if (unresolved.length === 0) {
    return subagents
  }
  const dispatchRows = db.db
    .prepare(
      `SELECT requested.value AS session,
        d.assignee_handle AS assignee_handle,
        d.creator_handle AS creator_handle,
        d.creator_mio_session_id AS creator_session,
        (SELECT r.coordinator_handle FROM runs r WHERE r.id = d.run_id AND r.legacy = 0) AS coordinator_handle,
        (SELECT ${currentRunCoordinatorMioSessionIdSql('r')} FROM runs r WHERE r.id = d.run_id AND r.legacy = 0) AS coordinator_session
        FROM json_each(?) requested
        JOIN dispatch_contexts d ON d.assignee_mio_session_id = requested.value
          AND d.rowid = (SELECT MAX(rowid) FROM dispatch_contexts WHERE assignee_mio_session_id = requested.value)`
    )
    .all(JSON.stringify(unresolved))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: schema-owned query selecting exactly these columns.
  for (const row of dispatchRows as unknown as SessionSubagentRow[]) {
    if (!dispatchRowBelongsToSubagent(row)) {
      continue
    }
    const canonical = resolve(row.session)
    if (requested.has(canonical)) {
      subagents.add(canonical)
    }
  }
  const remaining = unresolved.filter((id) => !subagents.has(resolve(id)))
  if (remaining.length === 0) {
    return subagents
  }
  const remoteRows = db.db
    .prepare(
      `SELECT requested.value AS session
        FROM json_each(?) requested
        WHERE EXISTS (SELECT 1 FROM remote_dispatches rd WHERE rd.conversation_id = requested.value)`
    )
    .all(JSON.stringify(remaining))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: schema-owned query selecting requested session ids.
  for (const row of remoteRows as unknown as { session: string }[]) {
    const canonical = resolve(row.session)
    if (requested.has(canonical)) {
      subagents.add(canonical)
    }
  }
  return subagents
}
