import type { SourceControlPanelState } from '../panel/use-panel-state'
import { useSourceControlBaseRefs } from '../sync/use-base-refs'
import { useSourceControlBranchCompare } from '../sync/use-branch-compare'
import { useSourceControlCreatePrIntentTarget } from './use-create-pr-intent-target'
import { useSourceControlReviewPushTarget } from './use-review-push-target'
import { useSourceControlHostedReviewProviderHint } from './use-hosted-review-provider-hint'
import { useSourceControlHostedReviewState } from './use-hosted-review-state'
import { useSourceControlLinkedReviews } from './use-linked-reviews'
import { resolveSourceControlSuppressedGitHubPRState } from './suppressed-github-pr'

export function useSourceControlReviewContext(panelState: SourceControlPanelState) {
  const hostedReviewState = useSourceControlHostedReviewState(panelState)
  const { hostedReview, hostedReviewCreation, hasSuppressedGitHubPR } = hostedReviewState
  const baseRefs = useSourceControlBaseRefs(panelState, hostedReview)
  const branchCompare = useSourceControlBranchCompare(panelState, baseRefs.compareBaseRef)
  const createPrIntentTarget = useSourceControlCreatePrIntentTarget(
    panelState,
    baseRefs.effectiveBaseRef
  )
  const linkedReviews = useSourceControlLinkedReviews(panelState, hostedReviewState)
  const providerHint = useSourceControlHostedReviewProviderHint(
    panelState,
    hostedReviewState,
    linkedReviews
  )
  useSourceControlReviewPushTarget(panelState, linkedReviews)
  const suppressedGitHubPRState = resolveSourceControlSuppressedGitHubPRState({
    worktree: panelState.activeWorktree ?? null,
    isFolder: panelState.isFolder,
    provider: providerHint.provisionalHostedReviewProvider,
    hasMatchingSuppressedPR: hasSuppressedGitHubPR,
    hostedReview,
    hostedReviewCreation,
    isHostedReviewCreationLoading: providerHint.isHostedReviewCreationLoading,
    hostedReviewCreationRequestFailed:
      providerHint.hostedReviewCreationRequestMatchesCurrent &&
      hostedReviewState.hostedReviewCreationRequestState?.status === 'failed'
  })

  return {
    ...hostedReviewState,
    ...baseRefs,
    ...branchCompare,
    ...createPrIntentTarget,
    ...linkedReviews,
    ...providerHint,
    suppressedGitHubPRState
  }
}
