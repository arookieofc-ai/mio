import type { SourceControlPanelFoundation } from '../panel/use-panel-foundation'
import { resolveSourceControlAiPrCreationDefaults } from '../../../../../../shared/source-control/ai/source-control-ai-operation-policy'
import { usePullRequestGenerationActions } from '../../hosted-review/creation/use-pull-request-generation-actions'
import {
  useSourceControlState,
  sourceControlConnectionId,
  useSourceControlScope
} from '../panel/worktree-scope'
import { useAppStore } from '@/store/index'
import {
  getPullRequestGenerationRecordKey,
  getPullRequestGenerationSeedRestoreKey
} from '@/store/slices/hosted-review/generation/pull-request-generation'

/** Persist generation in a store record so the composer can resume after tab switches. */
export function useSourceControlPullRequestGeneration({
  activeRepo,
  activeRepoTarget,
  activeWorktreeId,
  allocatePullRequestGenerationRequestId,
  branchName,
  hostedReviewCreateProvider,
  refreshGitStatusAfterPullRequestGeneration,
  setPullRequestGenerationRecord,
  updatePullRequestGenerationRecord,
  worktreePath
}: SourceControlPanelFoundation) {
  const scope = useSourceControlScope()
  const activePullRequestGenerationKey = getPullRequestGenerationRecordKey({
    worktreeId: activeWorktreeId,
    worktreePath,
    repoId: activeRepo?.id,
    branch: branchName
  })
  // Select only this owner's record so another worktree's generation cannot re-render this panel.
  const activePullRequestGenerationRecordCandidate = useSourceControlState((s) =>
    activePullRequestGenerationKey
      ? (s.pullRequestGenerationRecords[activePullRequestGenerationKey] ?? null)
      : null
  )
  const activePullRequestGenerationRecord =
    activePullRequestGenerationRecordCandidate &&
    activePullRequestGenerationRecordCandidate.context.repoId === activeRepo?.id &&
    activePullRequestGenerationRecordCandidate.context.branch === branchName
      ? activePullRequestGenerationRecordCandidate
      : null
  const activePullRequestGenerationSeedRestoreKey = getPullRequestGenerationSeedRestoreKey({
    recordKey: activePullRequestGenerationKey,
    record: activePullRequestGenerationRecord
  })
  const actions = usePullRequestGenerationActions({
    activePullRequestGenerationKey,
    activePullRequestGenerationRecord,
    activeWorktreeId,
    activeWorktreePath: worktreePath,
    allocatePullRequestGenerationRequestId,
    branch: branchName,
    copyHostId: scope?.executionHostId,
    getFallbackConnectionId: () => sourceControlConnectionId(scope, activeWorktreeId),
    getUseTemplate: () =>
      activeRepo
        ? resolveSourceControlAiPrCreationDefaults({
            settings: useAppStore.getState().settings ?? {},
            repo: activeRepo
          }).useTemplate
        : false,
    handleBranchChanged: (_generationKey, context) =>
      refreshGitStatusAfterPullRequestGeneration(context),
    hostedReviewCreateProvider,
    ownerTarget: activeRepoTarget,
    repo: activeRepo,
    setPullRequestGenerationRecord,
    updatePullRequestGenerationRecord
  })

  return {
    activePullRequestGenerationKey,
    activePullRequestGenerationRecord,
    activePullRequestGenerationSeedRestoreKey,
    ...actions
  }
}

export type SourceControlPullRequestGeneration = ReturnType<
  typeof useSourceControlPullRequestGeneration
>
