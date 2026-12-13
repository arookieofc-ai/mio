import { realpath } from 'node:fs/promises'
import type { Repo } from '../../../shared/repository/repo-types'
import type { GitWorktreeInfo } from '../../../shared/worktree/types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'
import {
  areWorktreePathsEqual,
  dedupeWorktreesByPath
} from '../../git/worktrees/catalog/worktree-path-comparison'

async function stillNamesRegisteredCheckout(repo: Repo, gitRoot: string): Promise<boolean> {
  if (areWorktreePathsEqual(repo.path, gitRoot)) {
    return true
  }
  if (getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
    return false
  }
  try {
    // A symlink may have been retargeted since the upgrade.
    const [realRepoPath, realGitRoot] = await Promise.all([realpath(repo.path), realpath(gitRoot)])
    return areWorktreePathsEqual(realRepoPath, realGitRoot)
  } catch {
    return false
  }
}

export async function preserveFolderUpgradeWorktreePath(
  repo: Repo,
  worktrees: GitWorktreeInfo[]
): Promise<GitWorktreeInfo[]> {
  const gitRoot = repo.folderUpgradeGitRootPath
  if (
    repo.kind !== 'git' ||
    typeof gitRoot !== 'string' ||
    !gitRoot ||
    !(await stillNamesRegisteredCheckout(repo, gitRoot))
  ) {
    return worktrees
  }
  // Apply after raw Git caches: this repo's locator must not leak into another registration.
  return dedupeWorktreesByPath(
    worktrees.map((worktree) =>
      areWorktreePathsEqual(worktree.path, gitRoot) ? { ...worktree, path: repo.path } : worktree
    )
  )
}

/** Same rewrite; named for structured-session authority paths that must not share the sync slot. */
export const preserveFolderUpgradeWorktreePathAsync = preserveFolderUpgradeWorktreePath
