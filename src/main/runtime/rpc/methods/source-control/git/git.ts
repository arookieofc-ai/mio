import { GIT_STATUS_METHODS } from './git-status-methods'
import { GIT_COMMIT_ACTION_METHODS } from './git-commit-action-methods'
import { workspaceMethod } from '../../method-by-permission'
import { GIT_COMMIT_MESSAGE_GENERATION_METHODS } from './git-commit-message-generation-methods'
import { GIT_BRANCH_METHODS } from './git-branch-methods'
import { GIT_DIFF_METHODS } from './git-diff-methods'
import {
  GitAbortOperation,
  GitBranchCompare,
  GitBulkDiscard,
  GitBulkPaths,
  GitBulkStage,
  GitCheckIgnored,
  GitCheckout,
  GitCommit,
  GitCommitCompare,
  GitContinueRebase,
  GitFilePath,
  GitResolveConflict,
  GitForkSync,
  GitHistory,
  GitRefs,
  GitPush,
  GitRebaseFromBase,
  GitRemoteCommitUrl,
  GitRemoteFileUrl,
  GitTargetedRemote,
  WorktreeSelector
} from '../../../../../../shared/rpc-contract/source-control/git-params'

export const GIT_METHODS = [
  ...GIT_STATUS_METHODS,
  workspaceMethod('git.checkIgnored', GitCheckIgnored, async (params, { runtime }) =>
    runtime.checkRuntimeGitIgnoredPaths(params.worktree, params.paths)
  ),
  workspaceMethod('git.refs', GitRefs, async (params, { runtime }) =>
    runtime.getRuntimeGitRefs(params.worktree, params.query)
  ),
  workspaceMethod('git.history', GitHistory, async (params, { runtime }) =>
    runtime.getRuntimeGitHistory(params.worktree, {
      limit: params.limit,
      baseRef: params.baseRef,
      branchOnly: params.branchOnly,
      branchListOnly: params.branchListOnly,
      refs: params.refs,
      historyToken: params.historyToken,
      skip: params.skip
    })
  ),
  workspaceMethod('git.mutationInFlight', WorktreeSelector, async (params, { runtime }) =>
    runtime.getRuntimeGitMutationInFlight(params.worktree)
  ),
  workspaceMethod('git.abortMerge', GitAbortOperation, async (params, { runtime }) =>
    runtime.abortRuntimeGitMerge(params.worktree, {
      expectedRunIdentity: params.expectedRunIdentity
    })
  ),
  workspaceMethod('git.completeMerge', WorktreeSelector, async (params, { runtime }) =>
    runtime.completeRuntimeGitMerge(params.worktree)
  ),
  workspaceMethod('git.abortRebase', GitAbortOperation, async (params, { runtime }) =>
    runtime.abortRuntimeGitRebase(params.worktree, {
      expectedRunIdentity: params.expectedRunIdentity
    })
  ),
  workspaceMethod('git.continueRebase', GitContinueRebase, async (params, { runtime }) =>
    runtime.continueRuntimeGitRebase(params.worktree, params.action, {
      expected: params.expected
    })
  ),
  workspaceMethod('git.rebaseAutoStash', WorktreeSelector, async (params, { runtime }) =>
    runtime.readRuntimeGitRebaseAutoStash(params.worktree)
  ),
  ...GIT_COMMIT_ACTION_METHODS,
  workspaceMethod('git.checkout', GitCheckout, async (params, { runtime }) =>
    runtime.checkoutRuntimeGitBranch(params.worktree, params.branch, params.detached)
  ),
  workspaceMethod('git.localBranches', WorktreeSelector, async (params, { runtime }) =>
    runtime.listRuntimeGitLocalBranches(params.worktree)
  ),
  ...GIT_BRANCH_METHODS,
  ...GIT_DIFF_METHODS,
  workspaceMethod('git.branchCompare', GitBranchCompare, async (params, { runtime }) =>
    runtime.getRuntimeGitBranchCompare(params.worktree, params.baseRef, params.admissionTier)
  ),
  workspaceMethod('git.commitCompare', GitCommitCompare, async (params, { runtime }) =>
    runtime.getRuntimeGitCommitCompare(params.worktree, params.commitId)
  ),
  workspaceMethod('git.fetch', GitTargetedRemote, async (params, { runtime }) =>
    params.pushTarget === undefined
      ? runtime.fetchRuntimeGit(params.worktree)
      : runtime.fetchRuntimeGit(params.worktree, params.pushTarget)
  ),
  workspaceMethod('git.forkSync', GitForkSync, async (params, { runtime }) =>
    runtime.syncRuntimeGitForkDefaultBranch(params.worktree, params.expectedUpstream)
  ),
  workspaceMethod('git.pull', GitTargetedRemote, async (params, { runtime }) =>
    params.pushTarget === undefined
      ? runtime.pullRuntimeGit(params.worktree)
      : runtime.pullRuntimeGit(params.worktree, params.pushTarget)
  ),
  workspaceMethod('git.fastForward', GitTargetedRemote, async (params, { runtime }) =>
    params.pushTarget === undefined
      ? runtime.fastForwardRuntimeGit(params.worktree)
      : runtime.fastForwardRuntimeGit(params.worktree, params.pushTarget)
  ),
  workspaceMethod('git.rebaseFromBase', GitRebaseFromBase, async (params, { runtime }) =>
    runtime.rebaseRuntimeGitFromBase(params.worktree, params.baseRef)
  ),
  workspaceMethod('git.push', GitPush, async (params, { runtime }) =>
    runtime.pushRuntimeGit(
      params.worktree,
      params.publish,
      params.pushTarget,
      params.forceWithLease
    )
  ),
  workspaceMethod('git.commit', GitCommit, async (params, { runtime }) =>
    runtime.commitRuntimeGit(params.worktree, params.message)
  ),
  ...GIT_COMMIT_MESSAGE_GENERATION_METHODS,
  workspaceMethod('git.stage', GitFilePath, async (params, { runtime }) =>
    runtime.stageRuntimeGitPath(params.worktree, params.filePath)
  ),
  workspaceMethod('git.bulkStage', GitBulkStage, async (params, { runtime }) =>
    runtime.bulkStageRuntimeGitPaths(params.worktree, params.filePaths, params.scope)
  ),
  workspaceMethod('git.resolveConflict', GitResolveConflict, async (params, { runtime }) =>
    runtime.resolveRuntimeGitConflict(params.worktree, params.filePath, params.resolution)
  ),
  workspaceMethod('git.unstage', GitFilePath, async (params, { runtime }) =>
    runtime.unstageRuntimeGitPath(params.worktree, params.filePath)
  ),
  workspaceMethod('git.bulkUnstage', GitBulkPaths, async (params, { runtime }) =>
    runtime.bulkUnstageRuntimeGitPaths(params.worktree, params.filePaths)
  ),
  workspaceMethod('git.discard', GitFilePath, async (params, { runtime }) =>
    runtime.discardRuntimeGitPath(params.worktree, params.filePath)
  ),
  workspaceMethod('git.bulkDiscard', GitBulkDiscard, async (params, { runtime }) =>
    runtime.bulkDiscardRuntimeGitPaths(params.worktree, params.filePaths, params.stagedPaths)
  ),
  workspaceMethod('git.remoteFileUrl', GitRemoteFileUrl, async (params, { runtime }) =>
    runtime.getRuntimeGitRemoteFileUrl(
      params.worktree,
      params.relativePath,
      params.line,
      params.endLine
    )
  ),
  workspaceMethod('git.remoteCommitUrl', GitRemoteCommitUrl, async (params, { runtime }) =>
    runtime.getRuntimeGitRemoteCommitUrl(params.worktree, params.sha)
  )
]
