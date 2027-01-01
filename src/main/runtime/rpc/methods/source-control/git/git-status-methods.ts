import { GIT_REVERT_CONFLICT_CLIENT_CAPABILITY } from '../../../../../../shared/git/commands/git-commit-action'
import type { GitConflictOperation } from '../../../../../../shared/git/status/git-status-types'
import {
  GitStatusParams,
  GitSubmoduleStatus,
  GitUpstreamStatusParams,
  WorktreeSelector
} from '../../../../../../shared/rpc-contract/source-control/git-params'
import { workspaceMethod } from '../../method-by-permission'

function projectConflictOperation(
  operation: GitConflictOperation,
  capabilities?: readonly string[]
): GitConflictOperation {
  return operation === 'revert' && !capabilities?.includes(GIT_REVERT_CONFLICT_CLIENT_CAPABILITY)
    ? 'unknown'
    : operation
}

export const GIT_STATUS_METHODS = [
  workspaceMethod(
    'git.submoduleStatus',
    GitSubmoduleStatus,
    async (params, { runtime, clientCapabilities }) => {
      const status = await runtime.getRuntimeGitSubmoduleStatus(
        params.worktree,
        params.submodulePath,
        params.area
      )
      return {
        ...status,
        conflictOperation: projectConflictOperation(status.conflictOperation, clientCapabilities)
      }
    }
  ),
  workspaceMethod(
    'git.status',
    GitStatusParams,
    async (params, { runtime, signal, clientCapabilities }) => {
      const options =
        params.includeIgnored === undefined &&
        params.includeLineStats === undefined &&
        params.bypassEffectiveUpstreamNegativeCache === undefined &&
        params.reuseLineStats === undefined &&
        params.branchLineTotalMergeBase === undefined &&
        params.admissionTier === undefined &&
        params.wakeWslDistro !== true &&
        signal === undefined
          ? undefined
          : {
              ...(params.includeIgnored === undefined
                ? {}
                : { includeIgnored: params.includeIgnored }),
              ...(params.includeLineStats === undefined
                ? {}
                : { includeLineStats: params.includeLineStats }),
              ...(params.bypassEffectiveUpstreamNegativeCache === true
                ? { bypassEffectiveUpstreamNegativeCache: true }
                : {}),
              ...(params.reuseLineStats === true ? { reuseLineStats: true } : {}),
              ...(params.branchLineTotalMergeBase === undefined
                ? {}
                : { branchLineTotalMergeBase: params.branchLineTotalMergeBase }),
              admissionTier: params.admissionTier ?? 'status',
              ...(params.wakeWslDistro === true ? { wakeWslDistro: true } : {}),
              ...(signal ? { signal } : {})
            }
      const status = await (options === undefined
        ? runtime.getRuntimeGitStatus(params.worktree, { admissionTier: 'status' })
        : runtime.getRuntimeGitStatus(params.worktree, options))
      return {
        ...status,
        conflictOperation: projectConflictOperation(status.conflictOperation, clientCapabilities)
      }
    }
  ),
  workspaceMethod('git.atRiskLocalFiles', WorktreeSelector, async (params, { runtime, signal }) =>
    runtime.readRuntimeWorktreeAtRiskLocalFiles(params.worktree, signal)
  ),
  workspaceMethod(
    'git.conflictOperation',
    WorktreeSelector,
    async (params, { runtime, clientCapabilities }) =>
      projectConflictOperation(
        await runtime.getRuntimeGitConflictOperation(params.worktree),
        clientCapabilities
      )
  ),
  workspaceMethod('git.upstreamStatus', GitUpstreamStatusParams, async (params, { runtime }) =>
    runtime.getRuntimeGitUpstreamStatus(
      params.worktree,
      params.pushTarget,
      params.divergedProbeMode ? { divergedProbeMode: params.divergedProbeMode } : undefined
    )
  )
]
