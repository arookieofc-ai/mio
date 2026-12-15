import { disabledPrimaryAction, primaryAction } from './source-control-primary-action-presentation'
import { shouldForcePushWithLeaseForUpstream } from '../../git/remotes/git-upstream-status'
import { supportsHostedReviewCreation } from '../hosted-review/hosted-review-creation-providers'
import { resolveCreateReviewIntentEligibility } from './source-control-create-review-intent'
import { resolveSourceControlPrimaryActionDuringRemoteOp } from './source-control-primary-action-in-flight'
import type {
  SourceControlCommitAreaPrimaryActionDecision,
  SourceControlPrimaryActionDecision,
  SourceControlPrimaryActionDecisionInputs
} from './source-control-primary-action-decision-types'
import { resolveUnpublishedSourceControlPrimaryAction } from './source-control-primary-unpublished-action'

export function resolveSourceControlPrimaryActionDecision(
  inputs: SourceControlPrimaryActionDecisionInputs
): SourceControlPrimaryActionDecision {
  const {
    stagedCount,
    hasUnstagedChanges,
    hasStageableChanges,
    hasMessage,
    hasUnresolvedConflicts,
    isCommitting,
    isRemoteOperationActive,
    upstreamStatus,
    prState,
    isPRStateLoading,
    hostedReviewCreation,
    branchCommitsAhead,
    hasCurrentBranch = true,
    canPushLinkedReviewWithoutUpstream = false,
    isPrIntentInFlight = false,
    isHostedReviewCreationLoading = false
  } = inputs

  if (isPrIntentInFlight) {
    return disabledPrimaryAction('create_pr_intent', 'prepare_review', 'create_pr')
  }

  if (isCommitting) {
    return disabledPrimaryAction('commit', 'commit_in_progress')
  }

  if (isRemoteOperationActive) {
    return resolveSourceControlPrimaryActionDuringRemoteOp(
      inputs,
      resolveSourceControlPrimaryActionDecision
    )
  }

  if (hasUnresolvedConflicts) {
    return disabledPrimaryAction('commit', 'resolve_conflicts_before_commit')
  }

  if (
    isHostedReviewCreationLoading &&
    hostedReviewCreation &&
    shouldOfferCreateReviewLoadingAction(hostedReviewCreation)
  ) {
    return disabledPrimaryAction('create_pr', 'checking_review_creation')
  }

  const createPrIntent = resolveCreatePrIntentDecision(inputs)
  if (createPrIntent) {
    return createPrIntent
  }

  const hasStaged = stagedCount > 0
  const hasOpenHostedReview = prState === 'open' || prState === 'draft'

  if (hasStaged && hasMessage) {
    return primaryAction('commit', 'commit_staged_changes')
  }

  if (hasStaged && !hasMessage) {
    return disabledPrimaryAction('commit', 'enter_commit_message')
  }

  if (!hasStaged && hasStageableChanges) {
    return primaryAction('stage', 'stage_all_changes')
  }

  if (!upstreamStatus) {
    return disabledPrimaryAction('commit', 'stage_file_to_commit')
  }

  if (!upstreamStatus.hasUpstream) {
    const unpublishedAction = resolveUnpublishedSourceControlPrimaryAction({
      hasCurrentBranch,
      isPRStateLoading,
      prState
    })

    if (unpublishedAction.kind === 'publish') {
      const linkedReviewAction = resolveLinkedReviewSourceControlPrimaryAction({
        hasOpenHostedReview,
        canPushLinkedReviewWithoutUpstream
      })
      if (linkedReviewAction) {
        return linkedReviewAction
      }
    }

    return unpublishedAction
  }

  // After an Mio rebase the remote holds old copies; Sync or Pull would merge them back.
  const pullSuppressed = inputs.suppressPullAfterRebase === true
  if (upstreamStatus.ahead > 0 && upstreamStatus.behind > 0) {
    if (shouldForcePushWithLeaseForUpstream(upstreamStatus)) {
      return {
        ...primaryAction('push', 'force_push_with_lease', 'force_push'),
        count: branchCommitsAhead,
        upstreamName: upstreamStatus.upstreamName,
        requiresForceWithLease: true
      }
    }
    // Sync stops on whitespace twins: Pull merges both; Force Push only after Mio's own rebase.
    if (inputs.divergedTwinsNextStep === 'force_push') {
      return {
        ...primaryAction('push', 'force_push_replaces', 'force_push'),
        ahead: upstreamStatus.ahead,
        behind: upstreamStatus.behind,
        upstreamName: upstreamStatus.upstreamName,
        requiresForceWithLease: true
      }
    }
    if (inputs.divergedTwinsNextStep === 'pull') {
      return { ...primaryAction('pull', 'pull_count'), count: upstreamStatus.behind }
    }
    if (!pullSuppressed) {
      return {
        ...primaryAction('sync', 'sync_counts'),
        ahead: upstreamStatus.ahead,
        behind: upstreamStatus.behind
      }
    }
  } else if (upstreamStatus.behind > 0) {
    if (!pullSuppressed) {
      return { ...primaryAction('pull', 'pull_count'), count: upstreamStatus.behind }
    }
  } else if (upstreamStatus.ahead > 0) {
    return { ...primaryAction('push', 'push_count'), count: upstreamStatus.ahead }
  }

  if (hostedReviewCreation?.canCreate) {
    return primaryAction('create_pr', 'create_review')
  }

  return disabledPrimaryAction(
    'commit',
    hasUnstagedChanges
      ? 'stage_file_to_commit'
      : pullSuppressed
        ? 'nothing_to_commit'
        : 'nothing_to_commit_up_to_date'
  )
}

function shouldOfferCreateReviewLoadingAction(
  hostedReviewCreation: SourceControlPrimaryActionDecisionInputs['hostedReviewCreation']
): boolean {
  if (!supportsHostedReviewCreation(hostedReviewCreation?.provider)) {
    return false
  }
  return (
    hostedReviewCreation.blockedReason !== 'existing_review' &&
    hostedReviewCreation.blockedReason !== 'unsupported_provider'
  )
}

export function resolveSourceControlCommitAreaPrimaryActionDecision(
  inputs: SourceControlPrimaryActionDecisionInputs
): SourceControlCommitAreaPrimaryActionDecision {
  // Review chrome must not replace the existing commit/mobile local or remote action.
  return resolveSourceControlPrimaryActionDecision({
    ...inputs,
    hostedReviewCreation: null,
    isPrIntentInFlight: false
  }) as SourceControlCommitAreaPrimaryActionDecision
}

/** Desktop commit area: once nothing is left to commit, push or pull, the next step is opening the review. */
export function resolveSourceControlDesktopCommitAreaPrimaryActionDecision(
  inputs: SourceControlPrimaryActionDecisionInputs
): SourceControlPrimaryActionDecision {
  const decision = resolveSourceControlCommitAreaPrimaryActionDecision(inputs)
  if (
    decision.titleIntent === 'nothing_to_commit_up_to_date' &&
    inputs.hostedReviewCreation?.canCreate === true &&
    !inputs.isPrIntentInFlight
  ) {
    return primaryAction('create_pr', 'create_review')
  }
  return decision
}

function resolveCreatePrIntentDecision(
  inputs: SourceControlPrimaryActionDecisionInputs
): SourceControlPrimaryActionDecision | null {
  const createPrIntent = resolveCreateReviewIntentEligibility({
    stagedCount: inputs.stagedCount,
    hasStageableChanges: inputs.hasStageableChanges,
    hasMessage: inputs.hasMessage,
    hasUnresolvedConflicts: inputs.hasUnresolvedConflicts,
    upstreamStatus: inputs.upstreamStatus,
    hostedReviewCreation: inputs.hostedReviewCreation,
    branchCommitsAhead: inputs.branchCommitsAhead,
    hasCurrentBranch: inputs.hasCurrentBranch
  })
  if (!createPrIntent.eligible) {
    return null
  }
  return primaryAction('create_pr_intent', 'prepare_review', 'create_pr')
}

function resolveLinkedReviewSourceControlPrimaryAction(args: {
  hasOpenHostedReview: boolean
  canPushLinkedReviewWithoutUpstream: boolean
}): SourceControlPrimaryActionDecision | null {
  if (!args.hasOpenHostedReview) {
    return null
  }
  if (args.canPushLinkedReviewWithoutUpstream) {
    return primaryAction('push', 'push_linked_review')
  }
  return disabledPrimaryAction('commit', 'linked_review_target_unavailable')
}
