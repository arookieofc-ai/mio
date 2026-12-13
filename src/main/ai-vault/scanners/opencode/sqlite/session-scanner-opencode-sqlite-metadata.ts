import {
  buildOpenCodeSqliteCandidatePath,
  splitOpenCodeSqliteCandidate
} from '../../../../../shared/agent-session/lifecycle/provider-handles/opencode-sqlite-session-path'
import { columnExists } from '../../../../opencode-usage/schema-helpers'
import type SyncDatabase from '../../../../sqlite/sync-database'
import type { SessionFileCandidate } from '../../../session-scanner-types'
import { scopedSessionRows } from '../../session-scanner-sqlite-scope-rows'
import {
  canReadOpenCodeSessions,
  type OpenCodeSqliteSessionTable
} from './session-scanner-opencode-sqlite-schema'

type SessionTimeRow = { time_created: number; time_updated: number }
type SessionListRow = SessionTimeRow & { id: string; directory?: unknown }
type OpenCodeSessionAgent = 'opencode' | 'opencode2' | 'zcode'

export function readOpenCodeSqliteSessionRows(
  db: SyncDatabase,
  table: OpenCodeSqliteSessionTable,
  limit: number,
  scopePaths: readonly string[] | undefined,
  dbPath: string,
  options: { deferSessionsToOpenCode2?: boolean } = {}
): Iterable<SessionListRow> {
  if (!canReadOpenCodeSessions(db, table)) {
    return []
  }
  const scoped = scopePaths !== undefined && scopePaths.length > 0
  const limited = Number.isFinite(limit) && !scoped
  const parentId = columnExists(db, table, 'parent_id') ? 'AND parent_id IS NULL' : ''
  const archived = columnExists(db, table, 'time_archived') ? 'AND time_archived IS NULL' : ''
  // OpenCode 2 copies v1 sessions into session_v2; listing both churns one search key (#52576).
  const migratedToV2 =
    options.deferSessionsToOpenCode2 && canReadOpenCodeSessions(db, 'session_v2')
      ? 'AND NOT EXISTS (SELECT 1 FROM session_v2 WHERE session_v2.id = session.id)'
      : ''
  const directory = scoped && columnExists(db, table, 'directory') ? ', directory' : ''
  const statement = db.prepare(
    `SELECT id, time_created, time_updated${directory}
          FROM ${table}
          WHERE 1=1 ${parentId} ${archived} ${migratedToV2}
          ORDER BY CASE WHEN time_updated > 0 THEN time_updated ELSE time_created END DESC
          ${limited ? 'LIMIT ?' : ''}`
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the query above selects exactly these metadata columns.
  const rows = (
    limited ? statement.all(limit) : scoped ? statement.iterate() : statement.all()
  ) as Iterable<SessionListRow>
  return scoped && scopePaths ? scopedSessionRows(rows, scopePaths, limit, dbPath) : rows
}

export function openCodeSqliteSessionTime(row: SessionTimeRow) {
  const mtimeMs =
    typeof row.time_updated === 'number' && row.time_updated > 0
      ? row.time_updated
      : row.time_created
  return { mtimeMs, modifiedAt: new Date(mtimeMs).toISOString() }
}

export function openCodeSqliteRowCandidate(
  row: SessionListRow,
  dbPath: string,
  agent: OpenCodeSessionAgent
): SessionFileCandidate {
  return {
    agent,
    file: {
      path: buildOpenCodeSqliteCandidatePath(dbPath, row.id),
      ...openCodeSqliteSessionTime(row)
    },
    codexHome: null
  }
}

export function dedupeOpenCodeSqliteCandidates(
  candidates: SessionFileCandidate[],
  agent: OpenCodeSessionAgent
): SessionFileCandidate[] {
  const bySessionId = new Map<string, SessionFileCandidate>()
  for (const candidate of candidates) {
    const parsed = splitOpenCodeSqliteCandidate(candidate.file.path, agent)
    if (!parsed) {
      continue
    }
    const previous = bySessionId.get(parsed.sessionId)
    if (!previous || candidate.file.mtimeMs > previous.file.mtimeMs) {
      bySessionId.set(parsed.sessionId, candidate)
    }
  }
  return [...bySessionId.values()].sort((left, right) => right.file.mtimeMs - left.file.mtimeMs)
}
