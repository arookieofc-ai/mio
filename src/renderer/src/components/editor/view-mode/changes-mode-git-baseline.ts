import { findWorktreeById } from '@/store/github/refresh/worktree-refresh'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import type { AppState } from '@/store/types'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { isFolderRepo } from '../../../../../shared/repository/repo-kind'

/** A plain folder project has no Git baseline, so Changes would mark every line as added. */
export function fileHasGitBaseline(state: AppState, file: Pick<OpenFile, 'worktreeId'>): boolean {
  if (parseWorkspaceKey(file.worktreeId)?.type === 'folder') {
    return false
  }
  const worktree = findWorktreeById(state, file.worktreeId)
  const repo = worktree ? getIndexedRepoMap(state.repos).get(worktree.repoId) : undefined
  return !repo || !isFolderRepo(repo)
}
