import { expect, it, vi } from 'vitest'
import { createTestStore, seedStore } from '../../../testing/app-store-test-fixture'
import { makeWorktree } from '../worktree.test-fixture'

const mockApi = {
  worktrees: {
    remove: vi.fn(),
    forgetLocal: vi.fn()
  },
  hooks: {
    check: vi.fn().mockResolvedValue({ hasHooks: false, hooks: null, mayNeedUpdate: false })
  }
}

// @ts-expect-error -- minimal window.api stub for the store under test
globalThis.window = { api: mockApi }

it('keeps a stale removal failure out of the next queued attempt', async () => {
  const store = createTestStore()
  const id = 'repo::/tmp/wt'
  seedStore(store, {
    repos: [{ id: 'repo', path: '/tmp/repo', displayName: 'repo', badgeColor: '', addedAt: 0 }],
    worktreesByRepo: { repo: [makeWorktree({ id, repoId: 'repo', hostId: 'local' })] }
  })

  let rejectRemoval: ((error: Error) => void) | undefined
  let removalStarted!: () => void
  const started = new Promise<void>((resolve) => {
    removalStarted = resolve
  })
  mockApi.worktrees.remove.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectRemoval = reject
        removalStarted()
      })
  )

  const prior = store.getState().removeWorktree({ id, executionHostId: 'local' })
  await started
  store.getState().clearWorktreeDeleteState(id, 'local')
  store.getState().markWorktreesQueuedForDeletion([{ id, hostId: 'local' }])
  rejectRemoval?.(new Error('Worktree has uncommitted or untracked changes.'))

  await expect(prior).resolves.toMatchObject({ ok: false, superseded: true })
  expect(store.getState().deleteStateByWorktreeId[`local|${id}`]).toMatchObject({
    phase: 'queued',
    isDeleting: true,
    canForceDelete: false
  })
})
