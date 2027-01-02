import type { SourceControlHostedReviewState } from './use-hosted-review-state'
import type { SourceControlPanelState } from '../panel/use-panel-state'
import { useMemo } from 'react'
import {
  hasPositiveHostedReviewNumberLink,
  hasResolvableHostedReviewPushTargetLink,
  resolveHostedReviewPushTargetForActions
} from '../../../../../../shared/source-control/hosted-review/hosted-review-push-target'

export function useSourceControlLinkedReviews(
  {
    activeRepo,
    activeWorktree,
    branchName,
    hostedReviewEntry,
    remoteStatus
  }: SourceControlPanelState,
  { currentPrFromQueue, hasSuppressedGitHubPR, hostedReview }: SourceControlHostedReviewState
) {
  const activePrFromQueue = hasSuppressedGitHubPR ? null : currentPrFromQueue
  const linkedGitHubPR = activeWorktree?.linkedPR ?? null
  const fallbackGitHubPRNumber = linkedGitHubPR == null ? (activePrFromQueue?.number ?? null) : null
  const linkedGitLabMR = activeWorktree?.linkedGitLabMR ?? null
  const linkedBitbucketPR = activeWorktree?.linkedBitbucketPR ?? null
  const linkedAzureDevOpsPR = activeWorktree?.linkedAzureDevOpsPR ?? null
  const linkedGiteaPR = activeWorktree?.linkedGiteaPR ?? null
  const hasHostedReviewLink = hasPositiveHostedReviewNumberLink({
    linkedGitHubPR,
    fallbackGitHubPR: fallbackGitHubPRNumber,
    linkedGitLabMR,
    linkedBitbucketPR,
    linkedAzureDevOpsPR,
    linkedGiteaPR
  })
  // SSH repos never fetch live reviews; treating them as loading would permanently block Publish Branch.
  const isHostedReviewStateLoading =
    !activeRepo?.connectionId && hasHostedReviewLink && hostedReviewEntry === undefined
  const hasResolvableReviewPushTargetLink = hasResolvableHostedReviewPushTargetLink({
    linkedGitHubPR,
    fallbackGitHubPR: fallbackGitHubPRNumber,
    linkedGitLabMR
  })
  const {
    canUseHostedReviewPushTarget,
    hostedReviewStateForActions,
    upstreamStatusForActions: remoteStatusForActions
  } = useMemo(
    () =>
      resolveHostedReviewPushTargetForActions({
        hasHostedReviewLink,
        hasResolvableHostedReviewPushTargetLink: hasResolvableReviewPushTargetLink,
        hostedReviewState: hostedReview?.state ?? null,
        isHostedReviewStateLoading,
        pushTarget: activeWorktree?.pushTarget,
        upstreamStatus: remoteStatus,
        branchName
      }),
    [
      activeWorktree?.pushTarget,
      branchName,
      hasHostedReviewLink,
      hasResolvableReviewPushTargetLink,
      hostedReview?.state,
      isHostedReviewStateLoading,
      remoteStatus
    ]
  )

  return {
    canUseHostedReviewPushTarget,
    fallbackGitHubPRNumber,
    hasHostedReviewLink,
    hasResolvableReviewPushTargetLink,
    hostedReviewStateForActions,
    isHostedReviewStateLoading,
    linkedAzureDevOpsPR,
    linkedBitbucketPR,
    linkedGitHubPR,
    linkedGitLabMR,
    linkedGiteaPR,
    remoteStatusForActions
  }
}

export type SourceControlLinkedReviews = ReturnType<typeof useSourceControlLinkedReviews>
