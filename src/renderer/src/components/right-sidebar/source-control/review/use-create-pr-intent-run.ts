import type { SourceControlPanelFoundation } from '../panel/use-panel-foundation'
import type { SourceControlCommitFlows } from '../commit/use-commit-flows'
import type { SourceControlReviewFlows } from './use-review-flows'
import { useSourceControlScope } from '../panel/worktree-scope'
import { useCallback } from 'react'
import { translate } from '@/i18n/i18n'
import { createCreatePrIntentRunToken } from './create-pr-intent-flow'
import { resolveWorktreeGitCopyNow } from '@/lib/workspace/ownership/worktree-git-copy'
import {
  createPrIntentRunIsCurrent,
  setCreatePrIntentNotice
} from '../panel/worktree-operation-store'
import type { CreatePrIntentNotice } from '../commit/commit-area-types'
import { runCreatePrIntentBranchPrep } from './create-pr-intent-branch-prep'
import { runCreatePrIntentReviewStep } from './create-pr-intent-review-step'
import { createCreatePrIntentRunSnapshot } from './create-pr-intent-run-snapshot'
import type { SourceControlCreatePrIntentProbes } from './use-create-pr-intent-probes'
import type { SourceControlCreatePrIntentReview } from './use-create-pr-intent-review'
import { runWithFinally } from '@/lib/run-with-finally'

export function useSourceControlCreatePrIntentRun(
  {
    activeRepo,
    activeWorktreeId,
    branchName,
    effectiveBaseRef,
    entries,
    getCreatePrIntentOperationTarget,
    isExecutingBulk,
    isRemoteOperationActive,
    operationStore,
    provisionalHostedReviewProvider,
    remoteStatus,
    setIsExecutingBulk,
    updateCommitDraft,
    worktreePath
  }: SourceControlPanelFoundation,
  {
    generateCommitMessageForCreatePrIntent,
    handleCommit,
    isGenerating,
    runRemoteAction
  }: SourceControlCommitFlows,
  { prGenerating }: SourceControlReviewFlows,
  {
    readHostedReviewCreationEligibilityForIntent,
    refreshBranchCompareForCreatePrIntent,
    refreshGitStatusForCreatePrIntent
  }: SourceControlCreatePrIntentProbes,
  { createHostedReviewForCreatePrIntent }: SourceControlCreatePrIntentReview
): { runCreatePrIntent: () => Promise<void> } {
  const scope = useSourceControlScope()
  const runCreatePrIntent = useCallback(async (): Promise<void> => {
    if (
      !activeRepo ||
      !activeWorktreeId ||
      !worktreePath ||
      !branchName ||
      isExecutingBulk ||
      isGenerating ||
      isRemoteOperationActive ||
      prGenerating
    ) {
      return
    }
    const { createPrIntentRun, isCommitting, isCreatingPr } = operationStore.getState()
    if (createPrIntentRun || isCommitting || isCreatingPr) {
      return
    }

    const token = createCreatePrIntentRunToken({
      repoId: activeRepo.id,
      worktreeId: activeWorktreeId,
      worktreePath,
      branch: branchName,
      // Preserve the UI provider so failed eligibility probes can synthesize the right host’s local prep steps.
      provider: provisionalHostedReviewProvider,
      // Pin the selected base across asynchronous commit/push steps.
      baseRef: effectiveBaseRef ?? null,
      // The run outlives navigation; its git answers stay on the copy it started from.
      pinnedCopy: resolveWorktreeGitCopyNow(activeWorktreeId, scope?.executionHostId)
    })
    const operationTarget = getCreatePrIntentOperationTarget(token)
    const snapshot = createCreatePrIntentRunSnapshot({
      initialEntries: entries,
      initialUpstreamStatus: remoteStatus,
      operationTarget,
      refreshGitStatusForCreatePrIntent,
      runIsCurrent: () => createPrIntentRunIsCurrent(operationStore, token),
      setIsExecutingBulk,
      token
    })
    const setNotice = (notice: CreatePrIntentNotice | null): void =>
      setCreatePrIntentNotice(operationStore, notice)
    operationStore.setState({ createPrIntentRun: token })
    setNotice({
      tone: 'muted',
      message: translate(
        'auto.components.right.sidebar.SourceControl.d37e68f61d',
        'Preparing branch for review…'
      )
    })

    await runWithFinally(
      async () => {
        try {
          const prepared = await runCreatePrIntentBranchPrep({
            generateCommitMessageForCreatePrIntent,
            handleCommit,
            operationStore,
            operationTarget,
            runRemoteAction,
            setCreatePrIntentNotice: setNotice,
            snapshot,
            token,
            updateCommitDraft
          })
          if (!prepared) {
            return
          }
          await runCreatePrIntentReviewStep({
            createHostedReviewForCreatePrIntent,
            operationTarget,
            readHostedReviewCreationEligibilityForIntent,
            refreshBranchCompareForCreatePrIntent,
            runRemoteAction,
            setCreatePrIntentNotice: setNotice,
            snapshot,
            token
          })
        } catch (error) {
          console.warn('[SourceControl] Create PR intent failed', error)
          if (!snapshot.abortIfStale()) {
            setNotice({
              tone: 'destructive',
              message: translate(
                'auto.components.right.sidebar.SourceControl.d7492cafce',
                'Could not refresh Source Control. Retry Create PR.'
              )
            })
          }
        }
      },
      () => {
        if (operationStore.getState().createPrIntentRun === token) {
          operationStore.setState({
            createPrIntentRun: null,
            ...(snapshot.wasAbortedByStaleTarget() ? { createPrIntentNotice: null } : {})
          })
        }
      }
    )
  }, [
    activeRepo,
    activeWorktreeId,
    branchName,
    createHostedReviewForCreatePrIntent,
    effectiveBaseRef,
    entries,
    generateCommitMessageForCreatePrIntent,
    getCreatePrIntentOperationTarget,
    handleCommit,
    isExecutingBulk,
    isGenerating,
    isRemoteOperationActive,
    operationStore,
    prGenerating,
    readHostedReviewCreationEligibilityForIntent,
    refreshGitStatusForCreatePrIntent,
    refreshBranchCompareForCreatePrIntent,
    provisionalHostedReviewProvider,
    remoteStatus,
    runRemoteAction,
    scope?.executionHostId,
    setIsExecutingBulk,
    updateCommitDraft,
    worktreePath
  ])

  return { runCreatePrIntent }
}
