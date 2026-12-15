import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import '../contract-constants'
import '../messages/mailbox-routing-page'
import '../dispatch-row-writer'
import '../attempt-outcome-projection'
import { createMioSessionId } from '../../../../../shared/agent-session/identity/mio-session-address'
import { readConnectorWorkerCandidates } from './connector-worker-candidates'

let directory: string
let db: OrchestrationDb
let runId: string
const chat = createMioSessionId(randomUUID)
// Rows are stamped and read at one fixed time.
const NOW = Date.UTC(2026, 10, 26, 12)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  directory = mkdtempSync(join(tmpdir(), 'mio-connector-worker-candidates-'))
  db = new OrchestrationDb(join(directory, 'orchestration.db'))
  runId = db.createRun({
    objective: 'thread',
    coordinatorHandle: null,
    coordinatorPaneKey: null
  }).id
})

afterEach(() => {
  vi.useRealTimers()
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

function startWorker(creatorDispatchId?: string): string {
  const task = db.createTask({ runId, spec: 'work' })
  const { dispatch } = db.createStartingWorkerDispatch({
    creator: {
      kind: 'session',
      mioSessionId: chat,
      ...(creatorDispatchId
        ? {}
        : { turnSource: 'connector' as const, answerDeliveryId: 'delivery-1' })
    },
    maxDepth: Number.MAX_SAFE_INTEGER,
    taskId: task.id,
    startOptions: {}
  })
  if (creatorDispatchId) {
    db.db
      .prepare('UPDATE dispatch_contexts SET creator_dispatch_id = ? WHERE id = ?')
      .run(creatorDispatchId, dispatch.id)
  }
  db.prepareStartingWorkerAuthority({
    dispatchId: dispatch.id,
    handle: `term_agent_${dispatch.id}`,
    paneKey: `tab_${dispatch.id}:leaf-agent-${dispatch.id}`,
    processIncarnation: 'pty-live:22222222-2222-4222-8222-222222222222',
    worktreeId: 'repo::/worktrees/child',
    hostScope: JSON.stringify({ kind: 'local', hostId: 'local' }),
    setupState: 'succeeded',
    effects: [],
    terminalOwnership: 'created'
  })
  return dispatch.id
}

it('keeps the answer delivery on a follow-up only for the original creator', () => {
  for (const creator of [chat, createMioSessionId(randomUUID)]) {
    const prior = startWorker()
    expect(db.getDispatchContextById(prior)?.creator_answer_delivery_id).toBe('delivery-1')
    db.db.prepare("UPDATE dispatch_contexts SET status = 'completed' WHERE id = ?").run(prior)
    const task = db.createTask({ runId, spec: 'follow up' })
    const { dispatch } = db.createStartingWorkerDispatch({
      creator: { kind: 'session', mioSessionId: creator },
      maxDepth: Number.MAX_SAFE_INTEGER,
      taskId: task.id,
      followUpOf: prior,
      startOptions: {}
    })
    expect(db.getDispatchContextById(dispatch.id)?.creator_answer_delivery_id).toBe(
      creator === chat ? 'delivery-1' : null
    )
  }
})

const openChildrenOf = () =>
  readConnectorWorkerCandidates(db, [chat], NOW).candidates.map((candidate) => [
    candidate.row.dispatchId,
    candidate.openChildren
  ])

it("marks a thread's worker whose own helpers are still open, and only while they are", () => {
  const lead = startWorker()
  expect(openChildrenOf()).toEqual([[lead, false]])
  const helper = startWorker(lead)
  // The helper isn't the thread's: the conversation read never lists it, only its lead's mark.
  expect(openChildrenOf()).toEqual([[lead, true]])
  db.db.prepare(`UPDATE dispatch_contexts SET status = 'completed' WHERE id = ?`).run(helper)
  expect(openChildrenOf()).toEqual([[lead, false]])
})
