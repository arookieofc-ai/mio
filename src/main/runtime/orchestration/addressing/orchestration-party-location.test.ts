import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { OrchestrationDb } from '../db/orchestration-db'
import '../db/contract-constants'
import '../db/messages/mailbox-routing-page'
import '../db/dispatch-row-writer'
import '../db/attempt-outcome-projection'
import { locateOrchestrationParty } from './orchestration-party-location'
import type { AgentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { AgentSessionRecordReader } from './session-lineage/structured-session-lineage'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function stubRecordReader(
  recordsById: Record<string, AgentSessionConversationView>
): AgentSessionRecordReader {
  return {
    getRecord: (id) => recordsById[id] ?? null,
    listRecords: () => Object.values(recordsById)
  }
}

function fakeConversationView(
  sessionId: string,
  location: AgentSessionConversationView['location']
): AgentSessionConversationView {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: locateSession reads only sessionId, location, and conversationCommand.
  return { sessionId, location, provider: 'codex' } as unknown as AgentSessionConversationView
}

it('locates a starting worker at its placed terminal before hand-over binds its assignee', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mio-party-location-'))
  dirs.push(dir)
  const db = new OrchestrationDb(join(dir, 'orchestration.db'))
  const task = db.createTask({ runId: 'run_legacy_local', spec: 'slow start' })
  const { dispatch } = db.createStartingWorkerDispatch({
    creator: { kind: 'system' },
    maxDepth: Number.MAX_SAFE_INTEGER,
    taskId: task.id,
    startOptions: {}
  })
  db.recordWorkerStage({
    dispatchId: dispatch.id,
    stage: 'terminal_readying',
    worktreeId: 'repo::worker',
    terminalHandle: 'term_starting'
  })
  const locate = () =>
    locateOrchestrationParty(`dispatch:${dispatch.id}`, {
      db,
      records: null,
      terminalPaneKey: (handle) => (handle === 'term_starting' ? 'tab_1:pane' : null),
      terminalHandleForPaneKey: () => null
    })
  expect(locate()).toEqual({ location: { kind: 'terminal', handle: 'term_starting' } })
  // A start that failed before hand-over never ran there, so the placed terminal no longer names it.
  db.failWorkerStart(dispatch.id, 'agent_readiness', 'never ready')
  expect(locate()).toEqual({ location: null })
  db.close()
})

it('canonicalizes local Windows backslash workspaceId while preserving remote, folder, and WSL UNC IDs', () => {
  const localWinId = '11111111-1111-4111-8111-111111111111'
  const remoteWinId = '22222222-2222-4222-8222-222222222222'
  const folderId = '33333333-3333-4333-8333-333333333333'
  const wslUncId = '44444444-4444-4444-8444-444444444444'
  const records = stubRecordReader({
    [localWinId]: fakeConversationView(localWinId, {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'repo-1::D:\\code\\orca',
      workspaceKind: 'git-worktree'
    }),
    [remoteWinId]: fakeConversationView(remoteWinId, {
      executionHostId: 'ssh:win-box',
      wslDistro: null,
      workspaceId: 'repo-1::D:\\code\\orca',
      workspaceKind: 'git-worktree'
    }),
    [folderId]: fakeConversationView(folderId, {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'folder:workspace-abc',
      workspaceKind: 'folder'
    }),
    [wslUncId]: fakeConversationView(wslUncId, {
      executionHostId: 'local',
      wslDistro: 'Ubuntu',
      workspaceId: 'repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\orca',
      workspaceKind: 'git-worktree'
    })
  })
  const locate = (sessionId: string) =>
    locateOrchestrationParty(`mio_session_id:${sessionId}`, {
      db: null,
      records,
      terminalPaneKey: () => null,
      terminalHandleForPaneKey: () => null
    })

  expect(locate(localWinId)).toEqual({
    location: { kind: 'chat', sessionId: localWinId, worktreeId: 'repo-1::D:/code/orca' }
  })
  expect(locate(remoteWinId)).toEqual({
    location: { kind: 'chat', sessionId: remoteWinId, worktreeId: 'repo-1::D:\\code\\orca' }
  })
  expect(locate(folderId)).toEqual({
    location: { kind: 'chat', sessionId: folderId, worktreeId: 'folder:workspace-abc' }
  })
  expect(locate(wslUncId)).toEqual({
    location: {
      kind: 'chat',
      sessionId: wslUncId,
      worktreeId: 'repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\orca'
    }
  })
})
