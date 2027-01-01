import type { SourceControlPanelState } from '../panel/use-panel-state'
import { useEffect, useMemo } from 'react'
import {
  buildLoadingHostedReviewCreationEligibility,
  resolveHostedReviewCreationProviderForTarget
} from './hosted-review-creation-eligibility-snapshot'
import { resolveProvisionalHostedReviewProvider } from './provisional-hosted-review-provider'
import { parseRemoteRepo } from './remote-repo'
import type { SourceControlHostedReviewState } from './use-hosted-review-state'
import type { SourceControlLinkedReviews } from './use-linked-reviews'

/** Remember the provider per repo/worktree/branch so refetches cannot flash GitHub copy on other hosts. */
export function useSourceControlHostedReviewProviderHint(
  {
    activeRepo,
    activeRepoId,
    activeWorktreeId,
    branchName,
    isGitBranchVisible: isBranchVisible,
    isFolder
  }: SourceControlPanelState,
  {
    hostedReview,
    hostedReviewCreation,
    hostedReviewCreationProviderHintRef,
    hostedReviewCreationRequestState
  }: SourceControlHostedReviewState,
  {
    fallbackGitHubPRNumber,
    linkedAzureDevOpsPR,
    linkedBitbucketPR,
    linkedGitHubPR,
    linkedGitLabMR,
    linkedGiteaPR
  }: SourceControlLinkedReviews
) {
  const shouldResolveHostedReviewCreation =
    isBranchVisible &&
    Boolean(activeRepo) &&
    !isFolder &&
    Boolean(branchName) &&
    branchName !== 'HEAD' &&
    Boolean(activeWorktreeId)
  const hostedReviewCreationRequestMatchesCurrent =
    hostedReviewCreationRequestState !== null &&
    activeRepo?.id === hostedReviewCreationRequestState.repoId &&
    activeWorktreeId === hostedReviewCreationRequestState.worktreeId &&
    branchName === hostedReviewCreationRequestState.branch
  const isHostedReviewCreationLoading =
    shouldResolveHostedReviewCreation &&
    hostedReviewCreationRequestMatchesCurrent &&
    hostedReviewCreationRequestState.status === 'loading' &&
    hostedReview === null
  const remoteInferredHostedReviewProvider = useMemo(
    () => parseRemoteRepo(activeRepo?.gitRemoteIdentity?.remoteUrl ?? '')?.provider ?? null,
    [activeRepo?.gitRemoteIdentity?.remoteUrl]
  )
  const provisionalHostedReviewProvider = useMemo(
    () =>
      resolveProvisionalHostedReviewProvider({
        hostedReview,
        hostedReviewCreationState: hostedReviewCreation
          ? {
              repoId: activeRepo?.id ?? '',
              data: hostedReviewCreation
            }
          : null,
        activeRepoId: activeRepo?.id ?? null,
        linkedGitHubPR,
        fallbackGitHubPR: fallbackGitHubPRNumber,
        linkedGitLabMR,
        linkedBitbucketPR,
        linkedAzureDevOpsPR,
        linkedGiteaPR,
        remoteInferredProvider: remoteInferredHostedReviewProvider
      }),
    [
      activeRepo?.id,
      fallbackGitHubPRNumber,
      hostedReview,
      hostedReviewCreation,
      linkedAzureDevOpsPR,
      linkedBitbucketPR,
      linkedGitHubPR,
      linkedGitLabMR,
      linkedGiteaPR,
      remoteInferredHostedReviewProvider
    ]
  )
  useEffect(() => {
    const hasConcreteProviderHint =
      hostedReview !== null ||
      hostedReviewCreation !== null ||
      linkedGitHubPR !== null ||
      fallbackGitHubPRNumber !== null ||
      linkedGitLabMR !== null ||
      linkedAzureDevOpsPR !== null ||
      linkedGiteaPR !== null

    if (!hasConcreteProviderHint) {
      return
    }

    hostedReviewCreationProviderHintRef.current = {
      repoId: activeRepo?.id ?? null,
      worktreeId: activeWorktreeId ?? null,
      branch: branchName,
      provider: provisionalHostedReviewProvider
    }
  }, [
    activeRepo?.id,
    activeWorktreeId,
    branchName,
    fallbackGitHubPRNumber,
    hostedReview,
    hostedReviewCreation,
    hostedReviewCreationProviderHintRef,
    linkedAzureDevOpsPR,
    linkedGiteaPR,
    linkedGitHubPR,
    linkedGitLabMR,
    provisionalHostedReviewProvider
  ])
  const hostedReviewCreationForHeader = useMemo(() => {
    // Disable stale eligibility during preflight while preserving the last provider’s copy.
    if (isHostedReviewCreationLoading) {
      const provider = resolveHostedReviewCreationProviderForTarget(
        hostedReviewCreationProviderHintRef.current,
        { repoId: activeRepoId, worktreeId: activeWorktreeId ?? null, branch: branchName },
        provisionalHostedReviewProvider
      )
      return buildLoadingHostedReviewCreationEligibility(provider)
    }
    return hostedReviewCreation
  }, [
    activeRepoId,
    activeWorktreeId,
    branchName,
    hostedReviewCreation,
    hostedReviewCreationProviderHintRef,
    isHostedReviewCreationLoading,
    provisionalHostedReviewProvider
  ])

  return {
    hostedReviewCreationForHeader,
    hostedReviewCreationRequestMatchesCurrent,
    isHostedReviewCreationLoading,
    provisionalHostedReviewProvider,
    shouldResolveHostedReviewCreation
  }
}

export type SourceControlHostedReviewProviderHint = ReturnType<
  typeof useSourceControlHostedReviewProviderHint
>
