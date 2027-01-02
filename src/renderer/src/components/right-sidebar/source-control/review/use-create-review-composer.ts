import type { SourceControlPanelFoundation } from '../panel/use-panel-foundation'
import type { SourceControlHostedReviewCreated } from './use-hosted-review-created'
import { resolveSourceControlAiEnabled } from '../../../../../../shared/source-control/ai/source-control-ai-operation-policy'
import { useAppStore } from '@/store'
import { useCallback } from 'react'
import { hasConfiguredSourceControlTextGenerationDefaults } from '../ai/text-generation-defaults'
import { useHostedReviewComposerFields } from '../../hosted-review/creation/use-hosted-review-composer-fields'
import { useSourceControlSectionActive } from '../panel/worktree-scope'
import type { SourceControlPullRequestGeneration } from './use-pull-request-generation'

export function useSourceControlCreateReviewComposer(
  {
    activeRepo,
    activeRepoTarget,
    activeWorktreeId,
    activeWorktree,
    branchName,
    effectiveBaseRef,
    fetchHostedReviewForBranch,
    hostedReviewCreateProvider,
    hostedReviewCreation,
    isCreatingPr,
    openPullRequestGenerationDialog,
    resolvedPrCreationDefaults,
    settings,
    sourceControlAiActionsVisible,
    updatePullRequestGenerationRecord,
    worktreePath
  }: SourceControlPanelFoundation,
  {
    activePullRequestGenerationKey,
    activePullRequestGenerationRecord,
    activePullRequestGenerationSeedRestoreKey,
    handleCancelGeneratePullRequestFieldsForActive,
    handleGeneratePullRequestFieldsForActive,
    handlePullRequestGenerationSeedRestored
  }: SourceControlPullRequestGeneration,
  { handleBranchChangedByPullRequestGeneration }: SourceControlHostedReviewCreated
) {
  const sectionActive = useSourceControlSectionActive()
  const composer = useHostedReviewComposerFields({
    activePullRequestGenerationKey,
    activePullRequestGenerationRecord,
    updatePullRequestGenerationRecord,
    fields: {
      open: hostedReviewCreation?.canCreate === true,
      repoId: activeRepo?.id ?? '',
      worktreeId: activeWorktreeId,
      worktreePath: worktreePath ?? '',
      branch: branchName,
      workspace: activeWorktree,
      eligibility: hostedReviewCreation,
      currentBaseRef: effectiveBaseRef,
      repo: activeRepo ?? null,
      settings,
      target: activeRepoTarget,
      submitting: isCreatingPr,
      prCreationDefaults: resolvedPrCreationDefaults,
      sourceControlAiActionsVisible,
      onBranchChangedByGeneration: handleBranchChangedByPullRequestGeneration,
      generation: {
        seedRestoreKey: activePullRequestGenerationSeedRestoreKey,
        onSeedRestored: handlePullRequestGenerationSeedRestored,
        onGenerate: handleGeneratePullRequestFieldsForActive,
        onCancelGenerate: handleCancelGeneratePullRequestFieldsForActive
      }
    },
    stackParent: {
      enabled: sectionActive && hostedReviewCreateProvider === 'github',
      repoPath: activeRepo?.path ?? '',
      repoId: activeRepo?.id ?? null,
      head: branchName,
      fetchHostedReviewForBranch
    }
  })
  const { handleGeneratePullRequestFields } = composer
  const handleGeneratePullRequestFieldsClick = useCallback((): void => {
    const currentSettings = useAppStore.getState().settings
    if (
      !currentSettings ||
      !resolveSourceControlAiEnabled({ settings: currentSettings, repo: activeRepo })
    ) {
      return
    }
    if (
      hasConfiguredSourceControlTextGenerationDefaults({
        actionId: 'pullRequest',
        settings: useAppStore.getState().settings,
        repo: activeRepo ?? null
      })
    ) {
      void handleGeneratePullRequestFields()
      return
    }
    openPullRequestGenerationDialog()
  }, [activeRepo, handleGeneratePullRequestFields, openPullRequestGenerationDialog])

  return { ...composer, handleGeneratePullRequestFieldsClick }
}

export type SourceControlCreateReviewComposer = ReturnType<
  typeof useSourceControlCreateReviewComposer
>
