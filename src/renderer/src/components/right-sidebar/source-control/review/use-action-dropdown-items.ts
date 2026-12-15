import { useMemo } from 'react'
import { resolveDropdownItems } from '../panel/source-control-dropdown-items'
import type { DropdownActionInputs } from '../../../../../../shared/source-control/dropdown/source-control-dropdown-item-types'
import type { GitBranchCompareSummary } from '../../../../../../shared/git/diff/git-diff-compare-types'
import type { SourceControlEntryGroups } from '../../../../../../shared/source-control/listing/source-control-section-order'
import type { SourceControlRebaseModel } from '../panel/base-rebase-state'

export type ActionDropdownItemsParams = {
  grouped: SourceControlEntryGroups
  commitMessage: string
  unresolvedConflictCount: number
  isCommitting: boolean
  isRemoteOperationActive: boolean
  isAbortingOperation: boolean
  conflictOperation: DropdownActionInputs['conflictOperation']
  remoteStatusForActions: DropdownActionInputs['upstreamStatus']
  hostedReviewStateForActions: DropdownActionInputs['prState']
  isHostedReviewStateLoading: boolean
  inFlightRemoteOpKind: DropdownActionInputs['inFlightRemoteOpKind']
  createReviewEligibility: DropdownActionInputs['hostedReviewCreation']
  isPullRequestOperationActive: boolean
  branchSummary: GitBranchCompareSummary | null
  branchName: string
  canUseHostedReviewPushTarget: boolean
  effectiveBaseRef: string | null
  rebaseMenu: Pick<
    SourceControlRebaseModel,
    'rebaseBehindCount' | 'rebaseBlockedByDirtyTree' | 'rebaseContinueState'
  >
  suppressPullAfterRebase: boolean
  divergedTwinsNextStep: DropdownActionInputs['divergedTwinsNextStep']
  hasUnstagedChanges: boolean
  hasStageableChanges: boolean
  hasPartiallyStagedChanges: boolean
  primaryAction: {
    disabled: boolean
    kind: NonNullable<DropdownActionInputs['primaryActionKind']>
    requiresForceWithLease?: boolean
  }
}

export function useActionDropdownItems({
  grouped,
  commitMessage,
  unresolvedConflictCount,
  isCommitting,
  isRemoteOperationActive,
  isAbortingOperation,
  conflictOperation,
  remoteStatusForActions,
  hostedReviewStateForActions,
  isHostedReviewStateLoading,
  inFlightRemoteOpKind,
  createReviewEligibility,
  isPullRequestOperationActive,
  branchSummary,
  branchName,
  canUseHostedReviewPushTarget,
  effectiveBaseRef,
  rebaseMenu,
  suppressPullAfterRebase,
  divergedTwinsNextStep,
  hasUnstagedChanges,
  hasStageableChanges,
  hasPartiallyStagedChanges,
  primaryAction
}: ActionDropdownItemsParams) {
  const { rebaseBehindCount, rebaseBlockedByDirtyTree, rebaseContinueState } = rebaseMenu
  return useMemo(
    () =>
      resolveDropdownItems({
        stagedCount: grouped.staged.length,
        hasUnstagedChanges,
        hasStageableChanges,
        hasPartiallyStagedChanges,
        hasMessage: commitMessage.trim().length > 0,
        hasUnresolvedConflicts: unresolvedConflictCount > 0,
        isCommitting,
        isRemoteOperationActive: isRemoteOperationActive || isAbortingOperation,
        conflictOperation,
        upstreamStatus: remoteStatusForActions,
        prState: hostedReviewStateForActions,
        isPRStateLoading: isHostedReviewStateLoading,
        inFlightRemoteOpKind,
        hostedReviewCreation: createReviewEligibility,
        isPullRequestOperationActive,
        branchCommitsAhead:
          branchSummary?.status === 'ready' ? (branchSummary.commitsAhead ?? 0) : undefined,
        hasCurrentBranch: Boolean(branchName),
        canPushLinkedReviewWithoutUpstream: canUseHostedReviewPushTarget,
        rebaseBaseRef: effectiveBaseRef,
        rebaseBehindCount,
        rebaseBlockedByDirtyTree,
        rebaseContinueReady: rebaseContinueState === 'ready',
        suppressPullAfterRebase,
        divergedTwinsNextStep,
        primaryActionKind: primaryAction.disabled ? undefined : primaryAction.kind,
        primaryRequiresForceWithLease: primaryAction.requiresForceWithLease === true
      }),
    [
      divergedTwinsNextStep,
      primaryAction.requiresForceWithLease,
      rebaseBehindCount,
      rebaseContinueState,
      rebaseBlockedByDirtyTree,
      suppressPullAfterRebase,
      primaryAction.disabled,
      primaryAction.kind,
      commitMessage,
      grouped.staged.length,
      hasStageableChanges,
      hasUnstagedChanges,
      hasPartiallyStagedChanges,
      isCommitting,
      conflictOperation,
      isAbortingOperation,
      isRemoteOperationActive,
      inFlightRemoteOpKind,
      createReviewEligibility,
      isPullRequestOperationActive,
      isHostedReviewStateLoading,
      hostedReviewStateForActions,
      canUseHostedReviewPushTarget,
      branchSummary?.commitsAhead,
      branchSummary?.status,
      branchName,
      effectiveBaseRef,
      remoteStatusForActions,
      unresolvedConflictCount
    ]
  )
}
