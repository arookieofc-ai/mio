import { existsSync } from 'node:fs'
import {
  isAiVaultAgent,
  type AiVaultScanIssue
} from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { extractString } from '../../../../shared/text/trimmed-string'
import { tableExists } from '../../../opencode-usage/schema-helpers'
import { asRecord } from '../../parsing/session-record-fields'
import {
  openCodeDatabaseScanIssue,
  readOpenCodeDatabase
} from '../opencode/sqlite/session-scanner-opencode-sqlite-open'
import {
  resolveMioJournalRecordCwd,
  type MioJournalDiscoveryRow,
  type MioJournalDiscoverValue,
  type MioJournalSqliteRequest,
  type MioJournalSqliteResponse
} from './mio-journal-sqlite-protocol'
import {
  captureMioJournalSqliteSession,
  parseMioJournalSqliteSession
} from './session-scanner-mio-journal-sqlite-read'

const FORGOTTEN_CHAT_PREFIX = 'journal.forgotten-chat:'

export function readMioJournalDiscoveryRows(args: {
  dbPath: string
  folderWorkspacePathsById?: Readonly<Record<string, string>>
}): MioJournalDiscoverValue {
  if (!existsSync(args.dbPath)) {
    return { rows: [], issues: [] }
  }
  const issues: AiVaultScanIssue[] = []
  try {
    const rows = readOpenCodeDatabase({
      dbPath: args.dbPath,
      read: (db) => {
        if (
          !tableExists(db, 'agent_session_records') ||
          !tableExists(db, 'journal_chat_state') ||
          !tableExists(db, 'journal_items')
        ) {
          return []
        }
        const hasMeta = tableExists(db, 'agent_session_store_meta')
        const forgottenFilter = hasMeta
          ? `AND NOT EXISTS (SELECT 1 FROM agent_session_store_meta m WHERE m.key = '${FORGOTTEN_CHAT_PREFIX}' || r.session_id)`
          : ''
        const statement = db.prepare(`
          SELECT
            r.session_id AS session_id,
            r.adopted_native_id AS native_id,
            json_extract(r.record_json, '$.provider') AS provider,
            json_extract(r.record_json, '$.location.executionHostId') AS execution_host_id,
            json_extract(r.record_json, '$.location.workspaceId') AS workspace_id,
            json_extract(r.record_json, '$.location.workspaceKind') AS workspace_kind,
            json_extract(r.record_json, '$.launchDirectory') AS launch_directory,
            json_extract(r.record_json, '$.updatedAt') AS record_updated_at,
            json_extract(r.record_json, '$.createdAt') AS record_created_at,
            c.last_sequence AS last_sequence,
            c.last_activity_at AS last_activity_at
          FROM agent_session_records AS r
          JOIN journal_chat_state AS c ON c.session_id = r.session_id
          WHERE c.epoch IS NOT NULL
            AND c.last_sequence > 0
            AND json_valid(r.record_json)
            ${forgottenFilter}
            AND EXISTS (
              SELECT 1 FROM journal_items AS i
              WHERE i.session_id = r.session_id
                AND i.epoch = c.epoch
                AND i.hidden = 0
                AND i.root = 1
                AND i.kind = 'message'
                AND i.message_role IN ('user', 'assistant')
                AND i.sequence > COALESCE(
                  (
                    SELECT MAX(cc.sequence) FROM journal_items AS cc
                    WHERE cc.session_id = r.session_id
                      AND cc.epoch = c.epoch
                      AND cc.hidden = 0
                      AND cc.context_clear = 1
                  ),
                  -1
                )
            )
        `)
        const found: MioJournalDiscoveryRow[] = []
        for (const raw of statement.all()) {
          const row = asRecord(raw)
          const sessionId = row ? extractString(row.session_id) : null
          const provider = row ? extractString(row.provider) : null
          const hostId = row ? extractString(row.execution_host_id) : null
          if (
            !row ||
            !sessionId ||
            !provider ||
            hostId !== LOCAL_EXECUTION_HOST_ID ||
            !isAiVaultAgent(provider)
          ) {
            continue
          }
          const cwd = resolveMioJournalRecordCwd(
            extractString(row.launch_directory),
            extractString(row.workspace_id),
            extractString(row.workspace_kind),
            args.folderWorkspacePathsById
          )
          const lastActivity = Number(row.last_activity_at ?? 0)
          const recordUpdated = Number(row.record_updated_at ?? 0)
          const recordCreated = Number(row.record_created_at ?? 0)
          const mtimeMs = Math.max(
            Number.isFinite(lastActivity) ? lastActivity : 0,
            Number.isFinite(recordUpdated) ? recordUpdated : 0,
            Number.isFinite(recordCreated) ? recordCreated : 0
          )
          found.push({
            sessionId,
            nativeId: extractString(row.native_id),
            agent: provider,
            cwd,
            mtimeMs,
            lastSequence: Math.max(0, Number(row.last_sequence ?? 0))
          })
        }
        return found
      }
    })
    return { rows, issues }
  } catch (error) {
    issues.push(openCodeDatabaseScanIssue(args.dbPath, error, 'devin'))
    return { rows: [], issues }
  }
}

export function handleMioJournalSqliteRequest(
  request: MioJournalSqliteRequest
): MioJournalSqliteResponse {
  try {
    switch (request.kind) {
      case 'mioJournalDiscover':
        return {
          id: request.id,
          ok: true,
          kind: 'mioJournalDiscover',
          value: readMioJournalDiscoveryRows({
            dbPath: request.dbPath,
            folderWorkspacePathsById: request.folderWorkspacePathsById
          })
        }
      case 'mioJournalParse':
        return {
          id: request.id,
          ok: true,
          kind: 'mioJournalParse',
          value: parseMioJournalSqliteSession({
            dbPath: request.dbPath,
            mioSessionId: request.mioSessionId,
            platform: request.platform,
            fullFirstUserPrompt: request.fullFirstUserPrompt,
            folderWorkspacePathsById: request.folderWorkspacePathsById
          })
        }
      case 'mioJournalCapture':
        return {
          id: request.id,
          ok: true,
          kind: 'mioJournalCapture',
          value: captureMioJournalSqliteSession({
            dbPath: request.dbPath,
            mioSessionId: request.mioSessionId,
            platform: request.platform,
            folderWorkspacePathsById: request.folderWorkspacePathsById
          })
        }
    }
  } catch (err) {
    return { id: request.id, ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
