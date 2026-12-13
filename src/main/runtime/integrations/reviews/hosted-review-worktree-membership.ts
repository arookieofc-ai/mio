import type { Repo } from '../../../../shared/repository/repo-types'
import { toWslExecutionSpace } from '../../../../shared/file-access/wsl-paths'
import { listRepoWorktreeGraph } from '../../../workspaces/catalog/repo-worktrees'
import {
  areWorktreePathsEqual,
  translateWorktreePath
} from '../../../git/worktrees/catalog/worktree-path-comparison'
import {
  readRepoCommonDirFromGit,
  readRepoLocation
} from '../../../git/worktrees/catalog/worktree-list-reader'
import { directGitProvider } from '../../../ssh/direct/direct-ssh-git'
import { hostedReviewSshConnectionId } from '../../../source-control/hosted-review-execution-host'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import { getStoredRepoExecutionHostId } from '../../../workspaces/execution-host/repo-execution-host'

// A cached catalog row can outlive a checkout replaced at the same path.
export async function assertWorktreeBelongsToLiveGitListing(
  repo: Repo,
  repoPath: string,
  wslDistro: string | undefined
): Promise<void> {
  if (areWorktreePathsEqual(repoPath, repo.path) || isFolderRepo(repo)) {
    return
  }
  const executionHostId = getStoredRepoExecutionHostId(repo)
  const connectionId = hostedReviewSshConnectionId(executionHostId)
  const worktrees =
    connectionId === null
      ? await listRepoWorktreeGraph({ ...repo, executionHostId }, { wslDistro }, { strict: true })
      : await directGitProvider(connectionId, repo.path).listWorktrees(repo.path)
  const registered = worktrees.some(
    (worktree) => !worktree.prunable && areWorktreePathsEqual(worktree.path, repoPath)
  )
  if (!registered) {
    throw new Error('Access denied: worktree does not belong to repository')
  }

  // Git can still list the old registration when another checkout has taken its place.
  if (connectionId !== null) {
    const [original] = worktrees
    const [current] = await directGitProvider(connectionId, repoPath).listWorktrees(repoPath)
    if (original && current && areWorktreePathsEqual(original.path, current.path)) {
      return
    }
  } else {
    const target = toWslExecutionSpace(repoPath)
    const [commonDir, current] = await Promise.all([
      readRepoCommonDirFromGit(repo.path, { wslDistro }),
      readRepoLocation(repoPath, target, { wslDistro })
    ])
    if (
      commonDir &&
      current &&
      areWorktreePathsEqual(
        translateWorktreePath(current.topLevel, repo.path, { wslDistro }),
        repoPath
      ) &&
      areWorktreePathsEqual(current.commonDir, commonDir)
    ) {
      return
    }
  }
  throw new Error('Access denied: worktree does not belong to repository')
}
