import { workspaceMethod } from '../../method-by-permission'
import { GitSwitchBranch } from '../../../../../../shared/rpc-contract/source-control/git-params'

export const GIT_BRANCH_METHODS = [
  workspaceMethod('git.switchBranch', GitSwitchBranch, async (params, { runtime }) =>
    runtime.switchRuntimeGitBranch(params.worktree, params.target)
  )
]
