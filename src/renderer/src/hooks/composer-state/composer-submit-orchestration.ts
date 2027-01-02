import type { ComposerTargetState } from './composer-target-state-contract'
import type { ComposerExternalSyncState } from './composer-external-sync-contract'
import type { ComposerSourceState } from './composer-source-state-contract'
import type { ComposerSubmitState } from './composer-submit-state-contract'
import { useFolderSubmitOrchestration } from './submission/folder-submit-orchestration'
import { useMultipleCreateReset } from './submission/multiple-create-reset'
import { useQuickSubmitSourcePreparation } from './submission/quick-submit-source-preparation'
import { useQuickSubmitPreparation } from './submission/quick-submit-preparation'
import { useQuickCreationExecution } from './submission/quick-creation-execution'
import { useQuickSubmitAction } from './submission/quick-submit-action'

export function useComposerSubmitOrchestration(
  target: ComposerTargetState,
  external: ComposerExternalSyncState,
  source: ComposerSourceState
): ComposerSubmitState {
  const folderSubmitOrchestration = useFolderSubmitOrchestration(target, {
    folderCreateDisabled: source.composerNavigationActions.folderCreateDisabled,
    resolvePendingSmartGitHubSubmit: external.githubSubmitResolution.resolvePendingSmartGitHubSubmit
  })
  const multipleCreateReset = useMultipleCreateReset(
    target,
    source.issueSourceActions.handleClearSmartNameSelection
  )
  const quickSubmitSourcePreparation = useQuickSubmitSourcePreparation(target)
  const quickSubmitPreparation = useQuickSubmitPreparation(
    target,
    quickSubmitSourcePreparation.prepareQuickSubmitSource
  )
  const quickCreationExecution = useQuickCreationExecution(target, {
    prepareQuickSubmit: quickSubmitPreparation.prepareQuickSubmit,
    resetForNextCreate: multipleCreateReset.resetForNextCreate
  })
  const quickSubmitAction = useQuickSubmitAction(target, {
    executeQuickCreation: quickCreationExecution.executeQuickCreation,
    resolvePendingSmartGitHubSubmit:
      external.githubSubmitResolution.resolvePendingSmartGitHubSubmit,
    showProjectRequiredError: source.branchStartPointActions.showProjectRequiredError,
    submitFolderTarget: folderSubmitOrchestration.submitFolderTarget
  })
  return {
    folderSubmitOrchestration,
    multipleCreateReset,
    quickSubmitSourcePreparation,
    quickSubmitPreparation,
    quickCreationExecution,
    quickSubmitAction
  }
}
