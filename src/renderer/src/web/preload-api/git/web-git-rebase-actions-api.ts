import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { callGitWorktreeRpc } from './web-git-write-rpc'

export function createGitRebaseActionsApi(): Pick<
  PreloadApi['git'],
  'continueRebase' | 'rebaseAutoStash' | 'rebaseFromBase'
> {
  return {
    continueRebase: async ({ worktreePath, action, expected }) =>
      callGitWorktreeRpc('git.continueRebase', worktreePath, { action, expected }),
    rebaseAutoStash: async ({ worktreePath }) =>
      callGitWorktreeRpc('git.rebaseAutoStash', worktreePath),
    rebaseFromBase: async ({ worktreePath, baseRef }) =>
      callGitWorktreeRpc('git.rebaseFromBase', worktreePath, { baseRef })
  }
}
