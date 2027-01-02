import { readSourceControlLaunchRecipeAgentId } from '../../../../../../shared/source-control/ai/source-control-launch-agent-selection'
import { SourceControlDialogLayer } from './dialog-layer'
import type { SourceControlPanelReadyProps } from './panel-props'

/** Every modal the panel can raise, kept outside the scrolling surface so none of them clip. */
export function SourceControlPanelDialogs({
  activeRepo,
  activeWorktree,
  model
}: SourceControlPanelReadyProps) {
  const {
    activeGroupId,
    activeWorktreeId,
    baseRefOwnedByWorktree,
    getLaunchActionRecipe,
    handleConfirmDiffCommentsClear,
    handleGenerate,
    handleGeneratePullRequestFields,
    pickerBaseRef,
    refreshBranchCompare,
    resolvedPendingDiffCommentsClear,
    setBaseRefDialogOpen,
    setPendingDiffCommentsClear,
    updateRepo,
    updateWorktreeMeta
  } = model

  return (
    <SourceControlDialogLayer
      clearNotesOpen={resolvedPendingDiffCommentsClear !== null}
      clearNotesDescription={model.pendingDiffCommentsClearDescription}
      clearNotesCount={model.pendingDiffCommentsClearCount}
      isClearingNotes={model.isClearingDiffComments}
      onDismissClearNotes={() => setPendingDiffCommentsClear(null)}
      onConfirmClearNotes={() => void handleConfirmDiffCommentsClear()}
      pendingDiscard={model.pendingDiscard}
      onCancelDiscard={model.cancelPendingDiscard}
      onConfirmDiscard={model.confirmPendingDiscard}
      baseRefDialogOpen={model.baseRefDialogOpen}
      onBaseRefDialogOpenChange={setBaseRefDialogOpen}
      baseRefRepoId={activeRepo.id}
      baseRefHostId={model.scope?.executionHostId ?? undefined}
      pickerBaseRef={pickerBaseRef}
      onSelectBaseRef={(ref) => {
        if (baseRefOwnedByWorktree && activeWorktreeId) {
          void updateWorktreeMeta(activeWorktreeId, { baseRef: ref })
        } else {
          void updateRepo(activeRepo.id, { worktreeBaseRef: ref })
        }
        setBaseRefDialogOpen(false)
        window.setTimeout(() => void refreshBranchCompare(), 0)
      }}
      onUsePrimaryBaseRef={() => {
        if (baseRefOwnedByWorktree && activeWorktreeId) {
          void updateWorktreeMeta(activeWorktreeId, { baseRef: undefined })
        } else {
          void updateRepo(activeRepo.id, { worktreeBaseRef: undefined })
        }
        setBaseRefDialogOpen(false)
        window.setTimeout(() => void refreshBranchCompare(), 0)
      }}
      sourceControlAiActionsVisible={model.sourceControlAiActionsVisible}
      resolveConflictsEditor={model.resolveConflictsEditor}
      resolveConflictsComposerOpen={model.resolveConflictsComposerOpen}
      recoveryContext={model.resolveConflictsRecoveryContext}
      onResolveConflictsComposerOpenChange={model.setResolveConflictsComposerOpen}
      resolveConflictsPrompt={model.resolveConflictsPrompt}
      worktreeId={activeWorktreeId}
      groupId={activeGroupId ?? activeWorktreeId}
      connectionId={model.activeConnectionId}
      repoId={activeRepo.id}
      launchPlatform={model.activeSourceControlLaunchPlatform}
      savedResolveConflictsAgentId={readSourceControlLaunchRecipeAgentId(
        getLaunchActionRecipe('resolveConflicts')
      )}
      savedResolveConflictsCommandInputTemplate={
        getLaunchActionRecipe('resolveConflicts').commandInputTemplate ?? null
      }
      savedResolveConflictsAgentArgs={getLaunchActionRecipe('resolveConflicts').agentArgs ?? null}
      onSaveAgentDefault={model.saveLaunchActionDefault}
      onOpenSourceControlAiSettings={model.openSourceControlAiSettings}
      commitGenerationDialogOpen={model.commitGenerationDialogOpen}
      onCommitGenerationDialogOpenChange={model.setCommitGenerationDialogOpen}
      pullRequestGenerationDialogOpen={model.pullRequestGenerationDialogOpen}
      onPullRequestGenerationDialogOpenChange={model.setPullRequestGenerationDialogOpen}
      settings={model.settings}
      repo={activeRepo}
      discoveryHostKey={model.sourceControlAiDiscoveryHostKey}
      linkedIssue={activeWorktree.linkedIssue ?? null}
      onGenerateCommitMessage={(params) => {
        void handleGenerate({ sourceControlAiResolvedParams: params })
      }}
      onSaveCommitMessageDefaults={model.handleSaveCommitMessageGenerationDefaults}
      onGeneratePullRequestFields={(params) => {
        void handleGeneratePullRequestFields({ sourceControlAiResolvedParams: params })
      }}
      onSavePullRequestDefaults={model.handleSavePullRequestGenerationDefaults}
    />
  )
}
