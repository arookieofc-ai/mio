import {
  buildOpenCodeSqliteCandidatePath,
  splitOpenCodeSqliteCandidate
} from '../../../../../shared/agent-session/lifecycle/provider-handles/opencode-sqlite-session-path'
import { columnExists, tableExists } from '../../../../opencode-usage/schema-helpers'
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

/** When OpenCode 2.x finished importing V1 rows, or null if it has not (or the store predates kv). */
function openCodeV1MigrationCompletedAt(db: SyncDatabase): number | null {
  if (
    !tableExists(db, 'kv') ||
    !['key', 'value', 'time_updated'].every((column) => columnExists(db, 'kv', column))
  ) {
    return null
  }
  const row: unknown = db
    .prepare("SELECT value, time_updated FROM kv WHERE key = 'migration.v1-v2' LIMIT 1")
    .get()
  if (
    typeof row !== 'object' ||
    row === null ||
    !('value' in row) ||
    typeof row.value !== 'string' ||
    !('time_updated' in row) ||
    typeof row.time_updated !== 'number'
  ) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(row.value)
    return typeof parsed === 'object' &&
      parsed !== null &&
      'phase' in parsed &&
      parsed.phase === 'completed'
      ? row.time_updated
      : null
  } catch {
    return null
  }
}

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
  // OpenCode 2.x imports V1 rows but leaves the legacy table, so a deleted V2 row would resurrect
  // its stale V1 copy. Rows 1.x wrote after the import exist only here and stay listed.
  const migratedAt =
    options.deferSessionsToOpenCode2 && table === 'session'
      ? openCodeV1MigrationCompletedAt(db)
      : null
  const directory = scoped && columnExists(db, table, 'directory') ? ', directory' : ''
  const statement = db.prepare(
    `SELECT id, time_created, time_updated${directory}
          FROM ${table}
          WHERE 1=1 ${parentId} ${archived} ${migratedToV2}
            ${migratedAt !== null ? 'AND (time_created > ? OR time_updated > ?)' : ''}
          ORDER BY CASE WHEN time_updated > 0 THEN time_updated ELSE time_created END DESC
          ${limited ? 'LIMIT ?' : ''}`
  )
  const params = [
    ...(migratedAt !== null ? [migratedAt, migratedAt] : []),
    ...(limited ? [limit] : [])
  ]
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the query above selects exactly these metadata columns.
  const rows = (
    scoped ? statement.iterate(...params) : statement.all(...params)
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
