import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { claudeProviderHandle } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { closeTestAgentSessionRecordStores } from '../../runtime/agent-session/records/agent-session-record-store-test-harness'
import type { AgentSessionRecordStore } from '../../runtime/agent-session/records/agent-session-record-store'
import { structuredAgentSessionForkBoundary } from '../agent-session-wire/acquisition/structured-agent-session-fork-boundary'
import type { JournalSqlDatabase } from './database/journal-sql-database'
import { SqlAgentSessionJournal } from './journal-sql-store'

export const BASE_TIME = 1_800_000_000_000
export const WORKSPACE_ID = 'workspace-1'
const roots: string[] = []
const openJournals: SqlAgentSessionJournal[] = []

afterEach(async () => {
  await Promise.allSettled(openJournals.splice(0).map((journal) => journal.close()))
  await closeTestAgentSessionRecordStores()
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true })
  }
})

export async function createLiveRecord(
  store: AgentSessionRecordStore,
  sessionId: string,
  suffix: string
) {
  const reserved = await store.reserveOwner({
    sessionId,
    location: {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: WORKSPACE_ID,
      workspaceKind: 'git-worktree'
    },
    provider: 'claude',
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/home/dev/.claude' },
    expectedFence: null,
    spawnToken: `spawn-${suffix}`,
    claimKeyId: 'key-1',
    handoffOperationId: null,
    probe: { outcome: 'reservation-unused' },
    operation: {
      callerKey: 'client-1',
      operationId: `${BASE_TIME}-${suffix.repeat(32)}`,
      fingerprint: `fp-${suffix}`
    },
    now: BASE_TIME
  })
  const fence = reserved.record.lease.runtimeFence
  await store.commitProcessIdentity({
    sessionId,
    fence,
    process: {
      hostId: 'local',
      pid: 4001,
      processStartTimeMs: BASE_TIME,
      spawnToken: `spawn-${suffix}`
    },
    now: BASE_TIME
  })
  return store.proveOwner({
    sessionId,
    fence,
    link: {
      linkId: `link-${suffix}`,
      handle: claudeProviderHandle(`provider-${suffix}`, null),
      origin: 'created',
      mintedAtFence: fence,
      observedAt: BASE_TIME
    },
    now: BASE_TIME
  })
}

export const textMessage = (text: string) => ({
  kind: 'message' as const,
  role: 'user' as const,
  blocks: [{ type: 'text' as const, text }]
})

export async function createForkRoot(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  roots.push(root)
  return root
}

export async function openForkJournal(
  database: JournalSqlDatabase,
  sessionId: string,
  suffix: string
) {
  const journal = await SqlAgentSessionJournal.open({
    database,
    identity: {
      sessionId,
      workspaceId: WORKSPACE_ID,
      hostId: 'local',
      agent: 'claude',
      providerHandle: claudeProviderHandle(`provider-${suffix}`, null)
    },
    now: () => BASE_TIME
  })
  openJournals.push(journal)
  return journal
}

export async function prepareForkSource(
  store: AgentSessionRecordStore,
  database: JournalSqlDatabase,
  sourceId: string
) {
  const sourceRecord = await createLiveRecord(store, sourceId, '3')
  const source = await openForkJournal(database, sourceId, '3')
  const assistant = await source.appendItem(
    { provider: 'claude', sessionId: sourceId, uuid: 'reply-1' },
    {
      kind: 'message',
      role: 'assistant',
      state: 'completed',
      blocks: [{ type: 'text', text: 'hello' }]
    },
    {
      fence: sourceRecord.lease.runtimeFence,
      ownerFence: sourceRecord.lease.runtimeFence,
      turnScope: AGENT_JOURNAL_THREAD_SCOPE
    }
  )

  return async function stageInto(targetId: string, suffix: string) {
    const targetRecord = await createLiveRecord(store, targetId, suffix)
    const target = await openForkJournal(database, targetId, suffix)
    const read = await source.reads.forkBoundary(assistant.itemId, undefined, true)
    const boundary = structuredAgentSessionForkBoundary(
      read.snapshot,
      sourceRecord,
      assistant.itemId,
      'tip'
    )
    const copy = await database.prepareForkCopy({
      source: {
        sessionId: sourceId,
        throughItemId: assistant.itemId,
        capability: 'tip',
        retained: boundary!.retained,
        location: sourceRecord.location,
        submissionsToken: read.submissionsToken
      }
    })
    const installation = await target.stageFork(copy, {
      fence: targetRecord.lease.runtimeFence,
      operationId: `${BASE_TIME}-${suffix.repeat(32)}`,
      fingerprint: `fork-${suffix}`
    })
    const receipt = store.conversationReceipts.forkBoundary(targetId, {
      sessionId: sourceId,
      itemId: assistant.itemId,
      childBoundary: { kind: 'start' }
    })
    return { target, targetRecord, installation, receipt }
  }
}
