import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { GitBranchCompareSummary } from '../../../../../../shared/git/diff/git-diff-compare-types'
import { isStageableStatusEntry } from '../../../../../../shared/source-control/listing/source-control-discard-all-sequence'
import { resolveCommitAreaPrimaryAction } from './source-control-primary-action'
import { resolveCreatePrHeaderAction } from './primary-create-pr-intent-action'
import { resolveVisibleCreatePrHeaderAction } from './create-pr-intent-state'
import type { SourceControlEntryGroups } from '../../../../../../shared/source-control/listing/source-control-section-order'
import { useActionDropdownItems } from './use-action-dropdown-items'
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

  const primaryAction = useMemo(
    () =>
      resolveCommitAreaPrimaryAction({
        stagedCount: grouped.staged.length,
        hasUnstagedChanges,
        hasStageableChanges,
        hasPartiallyStagedChanges,
        hasMessage: commitMessage.trim().length > 0,
        hasUnresolvedConflicts: unresolvedConflictCount > 0,
        isCommitting,
        isRemoteOperationActive: isRemoteOperationActive || isAbortingOperation,
        upstreamStatus: remoteStatusForActions,
        prState: hostedReviewStateForActions,
        isPRStateLoading: isHostedReviewStateLoading,
        inFlightRemoteOpKind,
        isRemoteOperationInAnotherWorktree,
        hostedReviewCreation: createReviewEligibility,
        branchCommitsAhead:
          branchSummary?.status === 'ready' ? (branchSummary.commitsAhead ?? 0) : undefined,
        hasCurrentBranch: Boolean(branchName),
        canPushLinkedReviewWithoutUpstream: canUseHostedReviewPushTarget,
        isPrIntentInFlight: isCreatePrIntentInFlight,
        suppressPullAfterRebase,
        divergedTwinsNextStep
      }),
    [
      suppressPullAfterRebase,
      divergedTwinsNextStep,
      commitMessage,
      grouped.staged.length,
      hasStageableChanges,
      hasUnstagedChanges,
      hasPartiallyStagedChanges,
      isCommitting,
      isAbortingOperation,
      isRemoteOperationActive,
      inFlightRemoteOpKind,
      isRemoteOperationInAnotherWorktree,
      createReviewEligibility,
      isHostedReviewStateLoading,
      hostedReviewStateForActions,
      canUseHostedReviewPushTarget,
      isCreatePrIntentInFlight,
      branchSummary?.commitsAhead,
      branchSummary?.status,
      branchName,
      remoteStatusForActions,
      unresolvedConflictCount
    ]
  )

  const createPrHeaderAction = useMemo(() => {
    if (hasSuppressedGitHubPRState) {
      return null
    }
    const action = resolveCreatePrHeaderAction(
      {
        stagedCount: grouped.staged.length,
        hasUnstagedChanges,
        hasStageableChanges,
        hasPartiallyStagedChanges,
        hasMessage: commitMessage.trim().length > 0,
        hasUnresolvedConflicts: unresolvedConflictCount > 0,
        isCommitting,
        isRemoteOperationActive: isRemoteOperationActive || isAbortingOperation,
        upstreamStatus: remoteStatus,
        prState: hostedReviewState,
        isPRStateLoading: isHostedReviewStateLoading,
        inFlightRemoteOpKind,
        hostedReviewCreation: createReviewHeaderEligibility,
        isHostedReviewCreationLoading:
          isHostedReviewCreationLoading && createReviewHeaderEligibility !== null,
        branchCommitsAhead:
          branchSummary?.status === 'ready' ? (branchSummary.commitsAhead ?? 0) : undefined,
        hasCurrentBranch: Boolean(branchName),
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
    branchName,
    branchSummary?.commitsAhead,
    branchSummary?.status,
    commitMessage,
    grouped.staged.length,
    hasPartiallyStagedChanges,
    hasStageableChanges,
    hasSuppressedGitHubPRState,
    hasUnstagedChanges,
    hostedReviewState,
    createReviewHeaderEligibility,
    hostedReviewReviewLabel,
    inFlightRemoteOpKind,
    isAbortingOperation,
    isCommitting,
    isCreatePrIntentInFlight,
    isCreatingPr,
    isHostedReviewCreationLoading,
    isHostedReviewStateLoading,
    isRemoteOperationActive,
    prGenerating,
    remoteStatus,
    unresolvedConflictCount,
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
  const dropdownItems = useActionDropdownItems({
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
    isPullRequestOperationActive: prGenerating || isCreatingPr || isCreatePrIntentInFlight,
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
  })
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
