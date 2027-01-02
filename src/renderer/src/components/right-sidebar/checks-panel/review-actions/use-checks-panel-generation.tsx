import { getConnectionId } from '@/lib/workspace/ownership/connection-context'
import { usePullRequestGenerationActions } from '../../hosted-review/creation/use-pull-request-generation-actions'
import type { ChecksPanelReviewState } from '../review-state/use-checks-panel-review-state'
import type { ChecksPanelControllerState } from '../panel/use-checks-panel-controller-state'

type ChecksPanelGenerationInput = ChecksPanelReviewState & ChecksPanelControllerState

export function useChecksPanelGeneration(model: ChecksPanelGenerationInput) {
  const {
    activePullRequestGenerationKey,
    activePullRequestGenerationRecord,
    activeWorktreeId,
    activeWorktreePath,
    allocatePullRequestGenerationRequestId,
    branch,
    handleBranchChangedByPullRequestGeneration,
    hostedReviewCreateProvider,
    ownerTarget,
    prCreationDefaults,
    prGenerationRecords,
    repo,
    setPullRequestGenerationRecord,
    updatePullRequestGenerationRecord
  } = model
  return usePullRequestGenerationActions({
    activePullRequestGenerationKey,
    activePullRequestGenerationRecord,
    activeWorktreeId,
    activeWorktreePath,
    allocatePullRequestGenerationRequestId,
    branch,
    cancelGenerationRecords: prGenerationRecords,
    getFallbackConnectionId: () => getConnectionId(activeWorktreeId) ?? undefined,
    getUseTemplate: () => prCreationDefaults.useTemplate,
    handleBranchChanged: handleBranchChangedByPullRequestGeneration,
    hostedReviewCreateProvider,
    ownerTarget,
    preserveRequiresPushBeforeCreate: true,
    repo,
    setPullRequestGenerationRecord,
    updatePullRequestGenerationRecord
  })
}

export type ChecksPanelGenerationState = ReturnType<typeof useChecksPanelGeneration>
