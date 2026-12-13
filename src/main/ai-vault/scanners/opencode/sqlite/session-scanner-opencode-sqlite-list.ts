import type { AiVaultScanIssue } from '../../../../../shared/ai-vault/contracts/ai-vault-types'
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
