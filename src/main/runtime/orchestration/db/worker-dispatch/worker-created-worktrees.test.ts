import { expect, it } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import { listWorkerCreatedWorktrees } from './worker-created-worktrees'

it('releases a reopened worker workspace only when its external owner has settled', () => {
  const db = new OrchestrationDb(':memory:')
  try {
    db.db.exec(`
      INSERT INTO runs (id, objective) VALUES ('run', 'bot');
      INSERT INTO dispatch_contexts (id, run_id, task_id, assignee_handle, status) VALUES
        ('creator', 'run', 'first', 'term', 'completed'),
        ('follow', 'run', 'second', 'term', 'dispatched');
      INSERT INTO worker_dispatches (dispatch_id, state, stage, worktree_id, agent_terminal_handle, effects)
        VALUES ('creator', 'succeeded', 'released', 'wt', 'term',
                '[{"kind":"worktree","id":"wt","action":"created_child"}]');
      INSERT INTO worker_terminal_resources (
        id, origin_dispatch_id, owner_dispatch_id, worktree_id, terminal_handle,
        ownership_state, release_state, retained_reason, created_at
      ) VALUES
        ('original', 'creator', 'creator', 'wt', 'term', 'released', 'released', NULL, '2026-10-01 00:00:00'),
        ('reopened', 'follow', 'follow', 'wt', 'term', 'external', 'not_requested', 'external_terminal', '2026-10-02 00:00:00');
    `)
    const released = () => listWorkerCreatedWorktrees(db).get('wt')?.released
    expect(released()).toBe(false)
    db.db
      .exec(`INSERT INTO worker_dispatches (dispatch_id, state, stage, worktree_id, agent_terminal_handle, effects)
                VALUES ('follow', 'ready', 'input_accepted', 'wt', 'term', '[]')`)
    db.db.exec("UPDATE worker_terminal_resources SET worktree_id = NULL WHERE id = 'reopened'")
    db.db.exec("UPDATE dispatch_contexts SET status = 'completed' WHERE id = 'follow'")
    expect(released()).toBe(false)
    db.db.exec("UPDATE worker_dispatches SET state = 'succeeded' WHERE dispatch_id = 'follow'")
    expect(released()).toBe(true)
    db.db.exec("UPDATE dispatch_contexts SET status = 'dispatched' WHERE id = 'follow'")
    expect(released()).toBe(false)
    db.db.exec("UPDATE dispatch_contexts SET status = 'completed' WHERE id = 'follow'")
    db.db.exec(`INSERT INTO worker_dispatches (dispatch_id, state, start_options)
                VALUES ('starting', 'starting', '{"resolvedWorktreeId":"wt"}')`)
    expect(released()).toBe(false)
    db.db.exec("UPDATE worker_dispatches SET state = 'failed' WHERE dispatch_id = 'starting'")
    expect(released()).toBe(true)
    db.db.exec(`UPDATE worker_terminal_resources
                SET ownership_state = 'owned', release_state = 'retained', retained_reason = 'user_kept'
                WHERE id = 'reopened'`)
    expect(released()).toBe(false)
  } finally {
    db.close()
  }
})
