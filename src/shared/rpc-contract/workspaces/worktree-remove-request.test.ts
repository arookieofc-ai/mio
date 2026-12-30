import { expect, it } from 'vitest'
import { WorktreeRemove, WorktreeRemoveRequest } from './worktree-params'

it('requires an explicit host and runtime when a removal must be rejected by legacy servers', () => {
  const selector = 'id:repo::/path'
  const worktree = { selector, runtimeId: 'runtime-a' }
  const hostId = 'runtime:paired'
  const qualified = { hostId, worktree }
  expect(WorktreeRemoveRequest.parse(qualified)).toEqual(qualified)
  expect(WorktreeRemove.safeParse(qualified).success).toBe(false)
  expect(WorktreeRemoveRequest.safeParse({ worktree }).success).toBe(false)
  expect(WorktreeRemoveRequest.safeParse({ hostId, worktree: { selector } }).success).toBe(false)
  expect(
    WorktreeRemoveRequest.safeParse({ hostId, worktree: { ...worktree, selector: 'branch' } })
      .success
  ).toBe(false)
  expect(WorktreeRemoveRequest.parse({ worktree: selector })).toEqual({ worktree: selector })
})
