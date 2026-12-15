import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../../sqlite/sync-database'
import { openJournalDomainDatabase } from './journal-domain-database'
import { normalizeLocalWindowsAgentSessionWorkspaceIds } from './journal-windows-workspace-id-normalization'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function recordJson(
  sessionId: string,
  location: {
    executionHostId: string
    wslDistro: string | null
    workspaceId: string
    workspaceKind: 'git-worktree' | 'folder'
  }
): string {
  return JSON.stringify({
    schemaVersion: 2,
    sessionId,
    provider: 'codex',
    location
  })
}

describe('normalizeLocalWindowsAgentSessionWorkspaceIds', () => {
  it('normalizes only local Windows drive backslash records and chat state idempotently', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mio-journal-win-norm-'))
    dirs.push(dir)
    const dbPath = join(dir, 'agent-session-domain.db')
    const initial = openJournalDomainDatabase(dbPath)
    const db = initial.db

    const localBackslash = recordJson('sess-local-win', {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'repo-1::D:\\code\\orca',
      workspaceKind: 'git-worktree'
    })
    const localAlreadyCanonical = recordJson('sess-local-ok', {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'repo-1::D:/code/orca',
      workspaceKind: 'git-worktree'
    })
    const remoteSsh = recordJson('sess-ssh-win', {
      executionHostId: 'ssh:win-box',
      wslDistro: null,
      workspaceId: 'repo-1::D:\\code\\orca',
      workspaceKind: 'git-worktree'
    })
    const folderWorkspace = recordJson('sess-folder', {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'folder:abc-123',
      workspaceKind: 'folder'
    })
    const wslUnc = recordJson('sess-wsl-unc', {
      executionHostId: 'local',
      wslDistro: 'Ubuntu',
      workspaceId: 'repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\orca',
      workspaceKind: 'git-worktree'
    })
    const opaqueUnreadable = 'opaque unreadable payload with D:\\code\\orca'

    const insertRecord = db.prepare(
      'INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)'
    )
    const insertState = db.prepare(
      'INSERT INTO journal_chat_state (session_id, workspace_id) VALUES (?, ?)'
    )
    insertRecord.run('sess-local-win', localBackslash)
    insertState.run('sess-local-win', 'repo-1::D:\\code\\orca')
    insertRecord.run('sess-local-ok', localAlreadyCanonical)
    insertState.run('sess-local-ok', 'repo-1::D:/code/orca')
    insertRecord.run('sess-ssh-win', remoteSsh)
    insertState.run('sess-ssh-win', 'repo-1::D:\\code\\orca')
    insertRecord.run('sess-folder', folderWorkspace)
    insertState.run('sess-folder', 'folder:abc-123')
    insertRecord.run('sess-wsl-unc', wslUnc)
    insertState.run('sess-wsl-unc', 'repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\orca')
    insertRecord.run('sess-opaque', opaqueUnreadable)
    insertState.run('sess-opaque', 'repo-1::D:\\code\\orca')
    db.close()

    // Reopening runs migrateJournalDomainSchema, which normalizes eligible rows once.
    const reopened = openJournalDomainDatabase(dbPath)
    try {
      const readRecord = (id: string) =>
        String(
          reopened.db
            .prepare('SELECT record_json FROM agent_session_records WHERE session_id = ?')
            .get(id)?.record_json
        )
      const readState = (id: string) =>
        String(
          reopened.db
            .prepare('SELECT workspace_id FROM journal_chat_state WHERE session_id = ?')
            .get(id)?.workspace_id
        )

      expect(JSON.parse(readRecord('sess-local-win')).location.workspaceId).toBe(
        'repo-1::D:/code/orca'
      )
      expect(readState('sess-local-win')).toBe('repo-1::D:/code/orca')

      expect(readRecord('sess-local-ok')).toBe(localAlreadyCanonical)
      expect(readRecord('sess-ssh-win')).toBe(remoteSsh)
      expect(readState('sess-ssh-win')).toBe('repo-1::D:\\code\\orca')
      expect(readRecord('sess-folder')).toBe(folderWorkspace)
      expect(readState('sess-folder')).toBe('folder:abc-123')
      expect(readRecord('sess-wsl-unc')).toBe(wslUnc)
      expect(readState('sess-wsl-unc')).toBe('repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\orca')
      expect(readRecord('sess-opaque')).toBe(opaqueUnreadable)
      expect(readState('sess-opaque')).toBe('repo-1::D:\\code\\orca')

      // Running the normalization pass again is a zero-write idempotent no-op.
      let transactionEntered = false
      const updated = normalizeLocalWindowsAgentSessionWorkspaceIds(reopened.db, (run) => {
        transactionEntered = true
        run()
      })
      expect(updated).toBe(0)
      expect(transactionEntered).toBe(false)
    } finally {
      reopened.db.close()
    }

    // Verify DB remains healthy when reopened directly.
    const verifyDb = new Database(dbPath, { readonly: true })
    verifyDb.close()
  })
})
