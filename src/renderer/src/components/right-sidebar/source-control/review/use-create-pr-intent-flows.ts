import type { SourceControlCommitFlows } from '../commit/use-commit-flows'
import type { SourceControlPanelFoundation } from '../panel/use-panel-foundation'
import { useSourceControlCreatePrIntentProbes } from './use-create-pr-intent-probes'
import { useSourceControlCreatePrIntentReview } from './use-create-pr-intent-review'
import { useSourceControlCreatePrIntentRun } from './use-create-pr-intent-run'
import type { SourceControlReviewFlows } from './use-review-flows'

/** Probe Git between intent steps so stale panel renders cannot mis-sequence commit/push/review. */
export function useSourceControlCreatePrIntentFlows(
  foundation: SourceControlPanelFoundation,
  commitFlows: SourceControlCommitFlows,
  reviewFlows: SourceControlReviewFlows
) {
  const {
    activeRepo,
    createHostedReview,
    getCreatePrIntentOperationTarget,
    hostedReviewCreateCopy,
    operationStore
  } = foundation
  const { handlePullRequestCreated, prBase, prBody } = reviewFlows

  const createPrIntentReview = useSourceControlCreatePrIntentReview({
    activeRepo,
    createHostedReview,
    getCreatePrIntentOperationTarget,
    handlePullRequestCreated,
    hostedReviewCreateCopy,
    operationStore,
    prBase,
    prImageUploadPendingRef: reviewFlows.prImageUploadPendingRef,
    prBody
  })
  const createPrIntentProbes = useSourceControlCreatePrIntentProbes(foundation)
  const createPrIntentRun = useSourceControlCreatePrIntentRun(
    foundation,
    commitFlows,
    reviewFlows,
    createPrIntentProbes,
    createPrIntentReview
  )

  return { ...createPrIntentReview, ...createPrIntentProbes, ...createPrIntentRun }
}
