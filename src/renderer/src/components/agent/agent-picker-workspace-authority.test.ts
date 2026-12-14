import { expect, it } from 'vitest'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../shared/workspace/identity/floating-workspace-id'
import { resolveAgentPickerWorkspaceId } from './agent-picker-workspace-scope'

it('keeps a remote floating picker from reading the floating workspace on the remote host', () => {
  expect(
    resolveAgentPickerWorkspaceId({
      worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
      contextWorktreeId: undefined,
      runtimeHost: true
    })
  ).toBeUndefined()
  expect(
    resolveAgentPickerWorkspaceId({
      worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
      contextWorktreeId: 'repo/worktree',
      runtimeHost: true
    })
  ).toBe('repo/worktree')
})

it('preserves local floating and concrete workspace scopes', () => {
  expect(
    resolveAgentPickerWorkspaceId({
      worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
      contextWorktreeId: undefined,
      runtimeHost: false
    })
  ).toBe(FLOATING_TERMINAL_WORKTREE_ID)
  expect(
    resolveAgentPickerWorkspaceId({
      worktreeId: 'repo/worktree',
      contextWorktreeId: undefined,
      runtimeHost: true
    })
  ).toBe('repo/worktree')
})
