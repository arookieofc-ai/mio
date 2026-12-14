import { basename } from 'node:path'
import type { AiVaultScanIssue } from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import { isOpenCodeV2DatabaseName } from '../../../../../shared/agent-session/lifecycle/provider-handles/opencode-database-name'
import {
  openCodeDatabaseScanIssue,
  readOpenCodeDatabase
} from './session-scanner-opencode-sqlite-open'
import type { SessionFileCandidate } from '../../../session-scanner-types'
import {
  dedupeOpenCodeSqliteCandidates,
  openCodeSqliteRowCandidate,
  readOpenCodeSqliteSessionRows
} from './session-scanner-opencode-sqlite-metadata'
import { canReadOpenCodeSessions } from './session-scanner-opencode-sqlite-schema'

// Keeps each IN list well under SQLite's bound-parameter limit.
const SESSION_ID_LOOKUP_CHUNK = 500

/** The given IDs the listings' session tables hold, however far past the list limit they sit. */
export function readStoredOpenCodeSessionIds(
  dbPath: string,
  sessionIds: readonly string[]
): string[] {
  return readOpenCodeDatabase({
    dbPath,
    read: (db) => {
      // Unlike the listings, this skips the parent_id and time_archived filters, so legacy JSON
      // for archived or child sessions is hidden too, as OpenCode hides them.
      const v2Only = isOpenCodeV2DatabaseName(basename(dbPath))
      const tables = ([...(v2Only ? [] : (['session'] as const)), 'session_v2'] as const).filter(
        (table) => canReadOpenCodeSessions(db, table)
      )
      const stored: string[] = []
      for (let start = 0; start < sessionIds.length; start += SESSION_ID_LOOKUP_CHUNK) {
        const chunk = sessionIds.slice(start, start + SESSION_ID_LOOKUP_CHUNK)
        const marks = chunk.map(() => '?').join(',')
        for (const table of tables) {
          const rows = db.prepare(`SELECT id FROM ${table} WHERE id IN (${marks})`).all(...chunk)
          for (const row of rows) {
            if (typeof row.id === 'string') {
              stored.push(row.id)
            }
          }
        }
      }
      return stored
    }
  })
}

/** List synthetic db#session candidates; skip absent session schemas and report database failures as scan issues. */
export async function listOpenCodeSqliteSessions(args: {
  dbPaths: readonly string[]
  limit: number
  issues: AiVaultScanIssue[]
  agent?: 'opencode' | 'zcode'
  /** Lists only sessions whose directory is in scope, newest `limit` of them. */
  scopePaths?: readonly string[]
}): Promise<SessionFileCandidate[]> {
  const candidates: SessionFileCandidate[] = []
  const agent = args.agent ?? 'opencode'
  for (const dbPath of args.dbPaths) {
    try {
      const rows = readOpenCodeDatabase({
        dbPath,
        read: (db) =>
          readOpenCodeSqliteSessionRows(db, 'session', args.limit, args.scopePaths, dbPath, {
            // ZCode has no v2 scanner, so it must keep listing migrated rows.
            deferSessionsToOpenCode2: agent === 'opencode'
          })
      })
      for (const row of rows) {
        candidates.push(openCodeSqliteRowCandidate(row, dbPath, agent))
      }
    } catch (err) {
      args.issues.push(openCodeDatabaseScanIssue(dbPath, err, agent))
    }
  }
  return dedupeOpenCodeSqliteCandidates(candidates, agent)
}
