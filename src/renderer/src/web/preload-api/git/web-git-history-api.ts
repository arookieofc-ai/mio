import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { callGitWorktreeRpc } from './web-git-write-rpc'

export function createGitHistoryApi(): Pick<PreloadApi['git'], 'history' | 'refs' | 'blame'> {
  return {
    refs: async ({ worktreePath, query }) =>
      callGitWorktreeRpc('git.refs', worktreePath, { query }),
    history: async ({ worktreePath, limit, baseRef, branchOnly, skip, refs, historyToken }) =>
      callGitWorktreeRpc('git.history', worktreePath, {
        limit,
        baseRef,
        branchOnly,
        refs,
        historyToken,
        skip
      }),
    // Large files with long history take seconds to blame, past the 30s default.
    blame: async ({ worktreePath, filePath, knownHeadOid }) =>
      callGitWorktreeRpc('git.blame', worktreePath, { filePath, knownHeadOid }, 120_000)
  }
}
