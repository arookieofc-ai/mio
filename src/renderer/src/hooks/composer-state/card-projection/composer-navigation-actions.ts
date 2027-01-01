import type { ComposerTargetState } from '../composer-target-state-contract'
import { useCallback } from 'react'
import { getTaskSourceRuntimeSettings } from '../../../../../shared/work-items/task-source-context'

export function useComposerNavigationActions(targetState: ComposerTargetState) {
  const {
    closeModal,
    openSettingsPage,
    openSettingsTarget,
    setActiveRuntimeEnvironmentPreference
  } = targetState.composerTargetStore
  const { selectedProjectGroup } = targetState.initialTargetState
  const { folderPathStatusBlocksCreate, folderTargetRequiresConnection } =
    targetState.runtimeTargetSelection
  const { smartNameJiraSourceContext } = targetState.sourceContextState
  const { sourceIntentBlocksCreate } = targetState.workspaceIdentityState
  const { creating } = targetState.asyncComposerState

  const handleOpenAgentSettings = useCallback((): void => {
    openSettingsTarget({ pane: 'agents', repoId: null })
    openSettingsPage()
    closeModal()
  }, [closeModal, openSettingsPage, openSettingsTarget])

  const handleOpenJiraSettings = useCallback((): void => {
    const runtimeEnvironmentId = getTaskSourceRuntimeSettings(
      smartNameJiraSourceContext
    ).activeRuntimeEnvironmentId
    const targetRuntimeEnvironmentId = runtimeEnvironmentId ?? null
    void setActiveRuntimeEnvironmentPreference(targetRuntimeEnvironmentId).then((selected) => {
      if (!selected) {
        return
      }
      openSettingsTarget({ pane: 'integrations', repoId: null })
      openSettingsPage()
      closeModal()
    })
  }, [
    closeModal,
    openSettingsPage,
    openSettingsTarget,
    setActiveRuntimeEnvironmentPreference,
    smartNameJiraSourceContext
  ])

  const folderCreateDisabled =
    creating ||
    sourceIntentBlocksCreate ||
    !selectedProjectGroup?.parentPath ||
    folderPathStatusBlocksCreate ||
    folderTargetRequiresConnection

  return {
    handleOpenAgentSettings,
    handleOpenJiraSettings,
    folderCreateDisabled
  }
}
