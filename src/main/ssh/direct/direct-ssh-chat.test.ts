import { expect, it, vi } from 'vitest'
import type { Repo } from '../../../shared/repository/repo-types'
import { getRepoMainWorktreeId } from '../../../shared/worktree/id'

vi.mock('./direct-ssh-workspace', () => ({
  directConnection: vi.fn(),
  isDirectSshTarget: (id: string) => id === 'ssh-target'
}))

const { directChatWorkspace } = await import('./direct-ssh-chat')

const repo = (overrides: Partial<Repo>): Repo => ({
  id: 'repo-1',
  path: '/local/app',
  displayName: 'app',
  badgeColor: '',
  addedAt: 1,
  ...overrides
})

it('restores the SSH project when a local project has the same repo id', () => {
  const localRepo = repo({
    path: 'C:/local/app',
    executionHostId: 'local'
  })
  const sshRepo = repo({
    path: '/remote/app',
    directSsh: true,
    executionHostId: 'ssh:ssh-target'
  })

  expect(directChatWorkspace([localRepo, sshRepo], getRepoMainWorktreeId(sshRepo))).toEqual({
    id: 'ssh-target',
    root: '/remote/app'
  })
})
