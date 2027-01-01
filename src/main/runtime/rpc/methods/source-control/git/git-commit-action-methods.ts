import { workspaceMethod } from '../../method-by-permission'
import {
  GitCommitAction,
  GitSequencer,
  GitCreateBranch
} from '../../../../../../shared/rpc-contract/source-control/git-params'

export const GIT_COMMIT_ACTION_METHODS = [
  workspaceMethod('git.createBranch', GitCreateBranch, async (params, { runtime }) =>
    runtime.createRuntimeGitBranch(params.worktree, params.name, params.startPoint)
  ),
  workspaceMethod('git.sequencerContinue', GitSequencer, async (params, { runtime }) =>
    runtime.sequencerContinueRuntimeGit(params.worktree, params.operation)
  ),
  workspaceMethod('git.sequencerAbort', GitSequencer, async (params, { runtime }) =>
    runtime.sequencerAbortRuntimeGit(params.worktree, params.operation, {
      expectedRunIdentity: params.expectedRunIdentity
    })
  ),
  workspaceMethod('git.cherryPick', GitCommitAction, async (params, { runtime }) =>
    runtime.cherryPickRuntimeGit(params.worktree, params.commitId)
  ),
  workspaceMethod('git.revert', GitCommitAction, async (params, { runtime }) =>
    runtime.revertRuntimeGit(params.worktree, params.commitId)
  )
]
