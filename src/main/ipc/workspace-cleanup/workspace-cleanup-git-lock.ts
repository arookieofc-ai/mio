import type { Worktree } from '../../../shared/worktree/types'
import { isReleasableDiedAddLock } from '../../workspaces/removal/died-worktree-add-lock'
import {
  WORKSPACE_CLEANUP_GIT_READ_TIMEOUT_MS,
  WorkspaceCleanupScanCancelledError,
  withWorkspaceCleanupTimeout
} from './workspace-cleanup-scan-primitives'
import type { LocalProjectWorktreeGitOptions } from '../../workspaces/execution-host/project-runtime-git-options'

/** Whether removal would refuse this row's Git lock; a check that cannot finish keeps the lock. */
export async function isWorkspaceCleanupLockedByGit(
  worktree: Pick<Worktree, 'locked' | 'lockReason' | 'path'>,
  repoPath: string,
  localGitOptions: LocalProjectWorktreeGitOptions = {},
  signal?: AbortSignal
): Promise<boolean> {
  if (!worktree.locked) {
    return false
  }
  try {
    return !(await withWorkspaceCleanupTimeout(
      () => isReleasableDiedAddLock(worktree, repoPath, localGitOptions),
      WORKSPACE_CLEANUP_GIT_READ_TIMEOUT_MS,
      'Timed out checking the worktree lock.',
      signal
    ))
  } catch (error) {
    if (error instanceof WorkspaceCleanupScanCancelledError) {
      throw error
    }
    return true
  }
}
