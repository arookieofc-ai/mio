import { afterEach, expect, it, vi } from 'vitest'
import { createWorkerReleaseFixture } from '../release/worker-release.test-fixture'
import { withRetryWorkerLaunchDefaults } from './worker-retry-launch-defaults'

afterEach(() => vi.restoreAllMocks())

it('preserves the recorded retry workspace across old rows and refuses a missing identity', async () => {
  const { db, runtime, startSettledWorker } = createWorkerReleaseFixture()
  try {
    const { taskId, dispatchId } = await startSettledWorker('failed')
    const retry = (worktree?: string) =>
      withRetryWorkerLaunchDefaults(runtime, db, taskId, { retryOf: dispatchId, worktree })
    await expect(retry()).resolves.toMatchObject({
      worktree: 'id:repo::worktree',
      inheritedWorktree: true
    })

    const update = db.db.prepare(
      'UPDATE worker_dispatches SET worktree_id = NULL, start_options = ? WHERE dispatch_id = ?'
    )
    update.run('{"resolvedWorktreeId":"folder:old-project"}', dispatchId)
    await expect(retry()).resolves.toMatchObject({ worktree: 'id:folder:old-project' })
    update.run('{}', dispatchId)
    await expect(retry()).rejects.toMatchObject({ code: 'worker_workspace_gone' })
    await expect(retry('current')).resolves.toMatchObject({ worktree: 'current' })
  } finally {
    db.close()
  }
})
