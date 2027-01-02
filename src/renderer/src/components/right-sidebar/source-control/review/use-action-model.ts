import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { GitBranchCompareSummary } from '../../../../../../shared/git/diff/git-diff-compare-types'
import { isStageableStatusEntry } from '../../../../../../shared/source-control/listing/source-control-discard-all-sequence'
import { resolveCommitAreaPrimaryAction } from './source-control-primary-action'
import { resolveCreatePrHeaderAction } from './primary-create-pr-intent-action'
import { resolveVisibleCreatePrHeaderAction } from './create-pr-intent-state'
import type { SourceControlEntryGroups } from '../../../../../../shared/source-control/listing/source-control-section-order'
import { resolveDropdownItems } from '../panel/source-control-dropdown-items'
import type { DropdownActionInputs } from '../../../../../../shared/source-control/dropdown/source-control-dropdown-item-types'
import type { SourceControlRebaseModel } from '../panel/base-rebase-state'

type PrimaryInput = Parameters<typeof resolveCommitAreaPrimaryAction>[0]
type HeaderInput = Parameters<typeof resolveCreatePrHeaderAction>[0]
type DropdownInput = DropdownActionInputs

export function useSourceControlActionModel({
  grouped,
  commitMessage,
  unresolvedConflictCount,
  isCommitting,
  isRemoteOperationActive,
  isAbortingOperation,
  remoteStatusForActions,
  hostedReviewStateForActions,
  isHostedReviewStateLoading,
  inFlightRemoteOpKind,
  isRemoteOperationInAnotherWorktree,
  hostedReviewCreation,
  branchSummary,
  branchName,
  canUseHostedReviewPushTarget,
  isCreatePrIntentInFlight,
  remoteStatus,
  hostedReviewState,
  hostedReviewCreationForHeader,
  isHostedReviewCreationLoading,
  prGenerating,
  isCreatingPr,
  hostedReviewReviewLabel,
  hasSuppressedGitHubPRState,
  conflictOperation,
  effectiveBaseRef,
  rebaseMenu,
  suppressPullAfterRebase,
  divergedTwinsNextStep
}: {
  grouped: SourceControlEntryGroups
  commitMessage: string
  unresolvedConflictCount: number
  isCommitting: boolean
  isRemoteOperationActive: boolean
  isAbortingOperation: boolean
  remoteStatusForActions: PrimaryInput['upstreamStatus']
  hostedReviewStateForActions: PrimaryInput['prState']
  isHostedReviewStateLoading: boolean
  isRemoteOperationInAnotherWorktree: boolean
  inFlightRemoteOpKind: PrimaryInput['inFlightRemoteOpKind']
  hostedReviewCreation: PrimaryInput['hostedReviewCreation']
  branchSummary: GitBranchCompareSummary | null
  branchName: string
  canUseHostedReviewPushTarget: boolean
  isCreatePrIntentInFlight: boolean
  remoteStatus: HeaderInput['upstreamStatus']
  hostedReviewState: HeaderInput['prState']
  hostedReviewCreationForHeader: HeaderInput['hostedReviewCreation']
  isHostedReviewCreationLoading: boolean
  prGenerating: boolean
  isCreatingPr: boolean
  hostedReviewReviewLabel: string
  hasSuppressedGitHubPRState: boolean
  conflictOperation: DropdownInput['conflictOperation']
  effectiveBaseRef: string | null
  rebaseMenu: Pick<
    SourceControlRebaseModel,
    'rebaseBehindCount' | 'rebaseBlockedByDirtyTree' | 'rebaseContinueState'
  >
  suppressPullAfterRebase: boolean
  divergedTwinsNextStep: PrimaryInput['divergedTwinsNextStep']
}) {
  const t = useTranslate()
  const languageRevision = useUiLanguageRevision()
  const createReviewEligibility = hasSuppressedGitHubPRState ? null : hostedReviewCreation
  const createReviewHeaderEligibility = hasSuppressedGitHubPRState
    ? null
    : hostedReviewCreationForHeader
  const hasUnstagedChanges = grouped.unstaged.length > 0 || grouped.untracked.length > 0
  const hasStageableChanges = useMemo(
    () =>
      grouped.unstaged.some(isStageableStatusEntry) ||
      grouped.untracked.some(isStageableStatusEntry),
    [grouped.unstaged, grouped.untracked]
  )
  const hasPartiallyStagedChanges = useMemo(() => {
    if (grouped.staged.length === 0 || grouped.unstaged.length === 0) {
      return false
    }
    const unstagedPaths = new Set(grouped.unstaged.map((entry) => entry.path))
    return grouped.staged.some((entry) => unstagedPaths.has(entry.path))
  }, [grouped.staged, grouped.unstaged])

  const actionState = useMemo(
    () => ({
      stagedCount: grouped.staged.length,
      hasUnstagedChanges,
      hasStageableChanges,
      hasPartiallyStagedChanges,
      hasMessage: commitMessage.trim().length > 0,
      hasUnresolvedConflicts: unresolvedConflictCount > 0,
      isCommitting,
      isRemoteOperationActive: isRemoteOperationActive || isAbortingOperation,
      isPRStateLoading: isHostedReviewStateLoading,
      inFlightRemoteOpKind,
      branchCommitsAhead:
        branchSummary?.status === 'ready' ? (branchSummary.commitsAhead ?? 0) : undefined,
      hasCurrentBranch: Boolean(branchName)
    }),
    [
      grouped.staged.length,
      hasUnstagedChanges,
      hasStageableChanges,
      hasPartiallyStagedChanges,
      commitMessage,
      unresolvedConflictCount,
      isCommitting,
      isRemoteOperationActive,
      isAbortingOperation,
      isHostedReviewStateLoading,
      inFlightRemoteOpKind,
      branchSummary?.status,
      branchSummary?.commitsAhead,
      branchName
    ]
  )
  const commitActionState = useMemo(
    () => ({
      ...actionState,
      upstreamStatus: remoteStatusForActions,
      prState: hostedReviewStateForActions,
      hostedReviewCreation: createReviewEligibility,
      canPushLinkedReviewWithoutUpstream: canUseHostedReviewPushTarget,
      suppressPullAfterRebase,
      divergedTwinsNextStep
    }),
    [
      actionState,
      remoteStatusForActions,
      hostedReviewStateForActions,
      createReviewEligibility,
      canUseHostedReviewPushTarget,
      suppressPullAfterRebase,
      divergedTwinsNextStep
    ]
  )
  const primaryAction = useMemo(
    () =>
      resolveCommitAreaPrimaryAction({
        ...commitActionState,
        isRemoteOperationInAnotherWorktree,
        isPrIntentInFlight: isCreatePrIntentInFlight
      }),
    [commitActionState, isRemoteOperationInAnotherWorktree, isCreatePrIntentInFlight]
  )

  const createPrHeaderAction = useMemo(() => {
    if (hasSuppressedGitHubPRState) {
      return null
    }
    const action = resolveCreatePrHeaderAction(
      {
        ...actionState,
        upstreamStatus: remoteStatus,
        prState: hostedReviewState,
        hostedReviewCreation: createReviewHeaderEligibility,
        isHostedReviewCreationLoading:
          isHostedReviewCreationLoading && createReviewHeaderEligibility !== null,
        isPrIntentInFlight: isCreatePrIntentInFlight
      },
      t
    )
    if ((prGenerating || isCreatingPr) && action?.kind === 'create_pr') {
      return {
        ...action,
        title: prGenerating
          ? t(
              'auto.components.right.sidebar.SourceControl.createPrIntentGeneratingDetails',
              'Generating review details…'
            )
          : t('auto.components.right.sidebar.SourceControl.fe5bd1a610', 'Creating {{value0}}...', {
              value0: hostedReviewReviewLabel
            }),
        disabled: true
      }
    }
    return action
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- translate() reads the UI language implicitly.
  }, [
    actionState,
    hasSuppressedGitHubPRState,
    hostedReviewState,
    createReviewHeaderEligibility,
    hostedReviewReviewLabel,
    isCreatePrIntentInFlight,
    isCreatingPr,
    isHostedReviewCreationLoading,
    prGenerating,
    remoteStatus,
    languageRevision,
    t
  ])
  const directCreatePrAction =
    createPrHeaderAction?.kind === 'create_pr' &&
    createReviewEligibility?.canCreate === true &&
    (!createPrHeaderAction.disabled || isCreatingPr || prGenerating)
      ? createPrHeaderAction
      : null
  const visibleCreatePrHeaderAction = resolveVisibleCreatePrHeaderAction({ createPrHeaderAction })
  const { rebaseBehindCount, rebaseBlockedByDirtyTree, rebaseContinueState } = rebaseMenu
  const isPullRequestOperationActive = prGenerating || isCreatingPr || isCreatePrIntentInFlight
  const dropdownItems = useMemo(
    () =>
      resolveDropdownItems({
        ...commitActionState,
        conflictOperation,
        isPullRequestOperationActive,
        rebaseBaseRef: effectiveBaseRef,
        rebaseBehindCount,
        rebaseBlockedByDirtyTree,
        rebaseContinueReady: rebaseContinueState === 'ready',
        primaryActionKind: primaryAction.disabled ? undefined : primaryAction.kind,
        primaryRequiresForceWithLease: primaryAction.requiresForceWithLease === true
      }),
    [
      commitActionState,
      conflictOperation,
      isPullRequestOperationActive,
      effectiveBaseRef,
      rebaseBehindCount,
      rebaseBlockedByDirtyTree,
      rebaseContinueState,
      primaryAction.disabled,
      primaryAction.kind,
      primaryAction.requiresForceWithLease
    ]
  )
  return {
    hasPartiallyStagedChanges,
    primaryAction,
    createPrHeaderAction,
    directCreatePrAction,
    visibleCreatePrHeaderAction,
    dropdownItems
  }
}

export type SourceControlActionModel = ReturnType<typeof useSourceControlActionModel>
