import type { GitCommitActionResult } from '../../../../../shared/git/commands/git-commit-action'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { callGitWorktreeRpc, callGitWriteRpc } from './web-git-write-rpc'

export function createGitCommitActionsApi(): Pick<
  PreloadApi['git'],
  'createBranch' | 'cherryPick' | 'revert' | 'sequencerAbort' | 'sequencerContinue'
> {
  return {
    createBranch: async ({ worktreePath, name, startPoint }) =>
      callGitWorktreeRpc('git.createBranch', worktreePath, { name, startPoint }),
    sequencerContinue: async ({ worktreePath, operation }) => {
      const result = await callGitWriteRpc<GitCommitActionResult | { ok: boolean }>(
        'git.sequencerContinue',
        worktreePath,
        { operation }
      )
      return typeof result === 'object' && result !== null && 'outcome' in result
        ? result
        : undefined
    },
    sequencerAbort: async ({ worktreePath, operation }) => {
      await callGitWorktreeRpc('git.sequencerAbort', worktreePath, { operation })
    },
    cherryPick: ({ worktreePath, commitId }) =>
      callGitWriteRpc('git.cherryPick', worktreePath, { commitId }),
    revert: ({ worktreePath, commitId }) =>
      callGitWriteRpc('git.revert', worktreePath, { commitId })
  }
}
