import { useCallback } from 'react'
import type { SourceControlPanelFoundation } from '../panel/use-panel-foundation'
import { useSourceControlCreatePrIntentCommitMessage } from '../review/use-create-pr-intent-commit-message'
import { useSourceControlConflictAbort } from '../sync/use-conflict-abort'
import { useSourceControlRemoteActionRunner } from '../sync/use-remote-action-runner'
import { useSourceControlRebaseContinue } from '../sync/use-rebase-continue'
import { resolveRebaseContinueState } from '../panel/base-rebase-state'
import { useSourceControlCommitAction } from './use-commit-action'
import { useSourceControlCommitMessageGeneration } from './use-commit-message-generation'

export function useSourceControlCommitFlows(foundation: SourceControlPanelFoundation) {
  const {
    activeRepoTarget,
    activeWorktree,
    activeWorktreeId,
    branchName,
    conflictOperation,
    effectiveBaseRef,
    fastForwardBranch,
    fetchBranch,
    grouped,
    operationStore,
    pullBranch,
    pushBranch,
    rebaseFromBase,
    refreshActiveGitStatusAfterMutation,
    refreshBranchCompareRef,
    refreshGitHistoryRef,
    remoteStatus,
    remoteStatusForActions,
    syncBranch,
    worktreePath
  } = foundation

  const commitAction = useSourceControlCommitAction(foundation)
  const commitMessageGeneration = useSourceControlCommitMessageGeneration(foundation)
  const { handleCommit: commitStagedChanges, handleCompleteMerge } = commitAction
  const { handleCancelGenerate } = commitMessageGeneration
  // Cancel box generation when committing its draft so a late reply cannot refill it; Create PR has its own target.
  const handleCommit = useCallback<typeof commitStagedChanges>(
    (messageOverride, options) => {
      if (!options?.target) {
        handleCancelGenerate()
      }
      return commitStagedChanges(messageOverride, options)
    },
    [commitStagedChanges, handleCancelGenerate]
  )
  const createPrIntentCommitMessage = useSourceControlCreatePrIntentCommitMessage(foundation)
  const remoteActionRunner = useSourceControlRemoteActionRunner({
    activeRepoTarget,
    activeWorktree,
    activeWorktreeId,
    branchName,
    effectiveBaseRef,
    fastForwardBranch,
    fetchBranch,
    grouped,
    handleCommit,
    operationStore,
    pullBranch,
    pushBranch,
    rebaseFromBase,
    refreshActiveGitStatusAfterMutation,
    refreshBranchCompareRef,
    refreshGitHistoryRef,
    remoteStatus,
    remoteStatusForActions,
    syncBranch,
    worktreePath
  })
  const conflictAbort = useSourceControlConflictAbort(foundation)
  const rebaseContinue = useSourceControlRebaseContinue({
    activeRepoTarget,
    activeWorktreeId,
    conflictOperation,
    operationStore,
    rebaseStopUnread:
      resolveRebaseContinueState(
        foundation.rebaseStop,
        foundation.activeGitStatusHead,
        foundation.rebaseStopInspectFailure
      ) === 'unknown',
    refreshActiveGitStatusAfterMutation,
    refreshBranchCompareRef,
    refreshGitHistoryRef,
    statusHead: foundation.activeGitStatusHead,
    rebaseStop: foundation.rebaseStop,
    inspectFailure: foundation.rebaseStopInspectFailure,
    indexObservation: foundation.rebaseIndexObservation,
    worktreePath
  })

  return {
    handleCommit,
    handleCompleteMerge,
    ...commitMessageGeneration,
    ...createPrIntentCommitMessage,
    ...remoteActionRunner,
    ...conflictAbort,
    ...rebaseContinue
  }
}

export type SourceControlCommitFlows = ReturnType<typeof useSourceControlCommitFlows>
