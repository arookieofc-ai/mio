import type { SourceControlPanelFoundation } from '../panel/use-panel-foundation'
import { useSourceControlCreateReviewComposer } from './use-create-review-composer'
import { useSourceControlHostedReviewCreated } from './use-hosted-review-created'
import { useSourceControlHostedReviewCreation } from './use-hosted-review-creation'
import { useSourceControlHostedReviewEligibility } from './use-hosted-review-eligibility'
import { useSourceControlPullRequestGeneration } from './use-pull-request-generation'

export function useSourceControlReviewFlows(foundation: SourceControlPanelFoundation) {
  const hostedReviewCreated = useSourceControlHostedReviewCreated(foundation)
  const pullRequestGeneration = useSourceControlPullRequestGeneration(foundation)
  const createReviewComposer = useSourceControlCreateReviewComposer(
    foundation,
    pullRequestGeneration,
    hostedReviewCreated
  )

  useSourceControlHostedReviewEligibility(foundation, createReviewComposer)
  const hostedReviewCreationAction = useSourceControlHostedReviewCreation(
    foundation,
    pullRequestGeneration,
    hostedReviewCreated,
    createReviewComposer
  )

  return {
    ...hostedReviewCreated,
    ...pullRequestGeneration,
    ...createReviewComposer,
    ...hostedReviewCreationAction
  }
}

export type SourceControlReviewFlows = ReturnType<typeof useSourceControlReviewFlows>
