import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from '../db/orchestration-db'
import { readSessionWorkerParentLineage } from './session-worker-parent-lineage'
import { testMioSessionId } from '../../../../shared/agent-session/identity/mio-session-address-test-fixture'

describe('readSessionWorkerParentLineage', () => {
  let db: OrchestrationDb

  beforeEach(() => {
    db = new OrchestrationDb(':memory:')
  })
  afterEach(() => db.close())

  function dispatchWorker(args: {
    taskId?: string
    runId: string
    creatorMioSessionId: string | null
    assigneeMioSessionId?: string | null
    taskSpec?: string
  }) {
    const task = db.createTask({ spec: args.taskSpec ?? 'work', runId: args.runId })
    const result = db.createStartingWorkerDispatch({
      creator: args.creatorMioSessionId
        ? { kind: 'session', mioSessionId: testMioSessionId(args.creatorMioSessionId) }
        : { kind: 'system' },
      maxDepth: Number.MAX_SAFE_INTEGER,
      taskId: task.id,
      startOptions: {}
    })
    if (args.assigneeMioSessionId) {
      db.db
        .prepare('UPDATE dispatch_contexts SET assignee_mio_session_id = ? WHERE id = ?')
        .run(args.assigneeMioSessionId, result.dispatch.id)
    }
    return result
  }

  it('resolves the creator session of the latest dispatch per worker session', () => {
    const run = db.createRun({
      objective: 'o',
      coordinatorHandle: null,
      coordinatorPaneKey: null,
      coordinatorMioSessionId: testMioSessionId('session-coordinator')
    })
    dispatchWorker({
      runId: run.id,
      creatorMioSessionId: testMioSessionId('session-creator-old'),
      assigneeMioSessionId: testMioSessionId('session-worker')
    })
    dispatchWorker({
      runId: run.id,
      creatorMioSessionId: testMioSessionId('session-creator-new'),
      assigneeMioSessionId: testMioSessionId('session-worker')
    })

    const lineage = readSessionWorkerParentLineage(db, [testMioSessionId('session-worker')])
    expect(lineage.get(testMioSessionId('session-worker'))).toBe(
      testMioSessionId('session-creator-new')
    )
  })

  it('falls back to the run coordinator session without a creator session', () => {
    const run = db.createRun({
      objective: 'o',
      coordinatorHandle: null,
      coordinatorPaneKey: null,
      coordinatorMioSessionId: testMioSessionId('session-coordinator')
    })
    dispatchWorker({
      runId: run.id,
      creatorMioSessionId: null,
      assigneeMioSessionId: testMioSessionId('session-worker')
    })

    const lineage = readSessionWorkerParentLineage(db, [testMioSessionId('session-worker')])
    expect(lineage.get(testMioSessionId('session-worker'))).toBe(
      testMioSessionId('session-coordinator')
    )
  })

  it('drops self-parenting and legacy-run coordinator sessions', () => {
    const run = db.createRun({
      objective: 'o',
      coordinatorHandle: null,
      coordinatorPaneKey: null,
      coordinatorMioSessionId: testMioSessionId('session-worker')
    })
    dispatchWorker({
      runId: run.id,
      creatorMioSessionId: testMioSessionId('session-worker'),
      assigneeMioSessionId: testMioSessionId('session-worker')
    })
    expect(
      readSessionWorkerParentLineage(db, [testMioSessionId('session-worker')]).has(
        testMioSessionId('session-worker')
      )
    ).toBe(false)

    db.db.prepare('UPDATE runs SET legacy = 1 WHERE id = ?').run(run.id)
    expect(
      readSessionWorkerParentLineage(db, [testMioSessionId('session-worker')]).has(
        testMioSessionId('session-worker')
      )
    ).toBe(false)
  })

  it('resolves parent lineage for remote SSH workers recorded in remote_dispatches', () => {
    const run = db.createRun({
      objective: 'remote',
      coordinatorHandle: null,
      coordinatorPaneKey: null,
      coordinatorMioSessionId: testMioSessionId('session-coordinator')
    })
    const task = db.createTask({ spec: 'remote work', runId: run.id })
    const workerSessionId = testMioSessionId('session-remote-worker')
    const creatorSessionId = testMioSessionId('session-local-parent')
    db.db
      .prepare(
        `INSERT INTO remote_dispatches
          (dispatch_id, conversation_id, run_id, environment_id, task_id, status, creator_mio_session_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'dispatched', ?, datetime('now'), datetime('now'))`
      )
      .run('disp-remote-1', workerSessionId, run.id, 'env-ssh-1', task.id, creatorSessionId)

    const lineage = readSessionWorkerParentLineage(db, [workerSessionId])
    expect(lineage.get(workerSessionId)).toBe(creatorSessionId)
  })

  it('ignores sessions with no dispatch rows', () => {
    expect(readSessionWorkerParentLineage(db, ['session-unknown']).size).toBe(0)
    expect(readSessionWorkerParentLineage(db, []).size).toBe(0)
  })
})
