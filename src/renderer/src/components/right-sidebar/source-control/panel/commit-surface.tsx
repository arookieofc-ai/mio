import { githubCreationImageUploadAddress } from '@/components/github/github-creation-image-upload-address'
import { CreateHostedReviewComposer } from '../../hosted-review/creation/CreateHostedReviewComposer'
import { CommitArea } from '../commit/commit-area'
import { localizedDivergedTwinsNextStep } from '../review/source-control-primary-action'
import type { SourceControlPanelReadyProps } from './panel-props'

type SourceControlCommitSurfaceProps = SourceControlPanelReadyProps & {
  showGenericEmptyState: boolean
}

export function SourceControlCommitSurface({
  activeRepo,
  model,
  showGenericEmptyState,
  worktreePath
}: SourceControlCommitSurfaceProps) {
  const {
    activeGroupId,
    activeWorktreeId,
    createPrIntentNotice,
    getLaunchActionRecipe,
    handleCreatePullRequest,
    isCreatingPr,
    isRemoteOperationActive,
    prRepoDefaultBaseRef,
    pushRecovery,
    remoteActionError,
    sourceControlAiActionsVisible,
    updateCommitDraft
  } = model
  const upstreamName = model.remoteStatusForActions?.upstreamName
  const divergedTwinsNotice = model.divergedTwinsNextStep
    ? localizedDivergedTwinsNextStep(model.divergedTwinsNextStep, upstreamName)
    : null
  // Sync's review stop is the only Sync error shown verbatim (others are rewritten), and the
  // warning line already names its next step; matching on text would break on a language switch.
  const hideTwinsSyncStop =
    divergedTwinsNotice !== null &&
    remoteActionError?.kind === 'sync' &&
    remoteActionError.message === remoteActionError.rawError

  if (model.directCreatePrAction) {
    return (
      <CreateHostedReviewComposer
        key={`${activeRepo.id}:${activeWorktreeId ?? worktreePath}:${model.branchName}`}
        imageUploadPending={model.prImageUploadPending}
        imageUpload={githubCreationImageUploadAddress(
          activeRepo,
          worktreePath,
          model.hostedReviewCreateProvider,
          model.onPrImageUploadPending
        )}
        provider={model.hostedReviewCreateProvider}
        branch={model.branchName}
        base={model.prBase}
        repoDefaultBase={prRepoDefaultBaseRef}
        setBase={model.setPrBase}
        title={model.prTitle}
        setTitle={model.setPrTitle}
        body={model.prBody}
        setBody={model.setPrBody}
        draft={model.prDraft}
        setDraft={model.setPrDraft}
        stackedCreationSupported={model.prStackedCreationSupported}
        stackParentReview={model.stackParentReview}
        baseQuery={model.prBaseQuery}
        setBaseQuery={model.setPrBaseQuery}
        baseResults={model.prBaseResults}
        setBaseResults={model.setPrBaseResults}
        baseSearchPending={model.prBaseSearchPending}
        baseSearchError={model.prBaseSearchError}
        aiGenerationEnabled={sourceControlAiActionsVisible && model.prAiGenerationEnabled}
        generating={model.prGenerating}
        generateDisabled={model.prGenerateDisabled}
        generateDisabledReason={model.prGenerateDisabledReason}
        generateError={model.prGenerateError}
        createError={
          createPrIntentNotice?.tone === 'destructive' ? createPrIntentNotice.message : null
        }
        isCreating={isCreatingPr}
        primaryAction={model.directCreatePrAction}
        dropdownItems={model.dropdownItems}
        onGenerate={model.handleGeneratePullRequestFieldsClick}
        onCancelGenerate={model.handleCancelGeneratePullRequestFields}
        onPrimaryAction={(stacked) => {
          void handleCreatePullRequest(stacked)
        }}
        onDropdownAction={model.handleActionInvoke}
      />
    )
  }

  return (
    <CommitArea
      worktreeId={activeWorktreeId}
      connectionId={model.activeConnectionId}
      repoId={activeRepo.id}
      launchPlatform={model.activeSourceControlLaunchPlatform}
      commitMessage={model.commitMessage}
      commitError={model.commitError}
      commitFailureRecoveryPrompt={model.commitFailureRecoveryPrompt}
      pushRecovery={pushRecovery}
      remoteActionError={
        pushRecovery || hideTwinsSyncStop ? null : (remoteActionError?.message ?? null)
      }
      divergedTwinsNotice={divergedTwinsNotice}
      createPrIntentNotice={createPrIntentNotice}
      isCommitting={model.isCommitting}
      isFixingCommitFailureWithAI={model.isLaunchingCommitFailureAgent}
      isFixingPushFailureWithAI={model.isLaunchingPushFailureAgent}
      isCreatingPr={isCreatingPr || model.isCreatePrIntentInFlight}
      isCreatePrIntentInFlight={model.isCreatePrIntentInFlight}
      groupId={activeGroupId ?? activeWorktreeId}
      showComposer={!showGenericEmptyState}
      sourceControlAiActionsVisible={sourceControlAiActionsVisible}
      aiAgentConfigured={model.resolvedCommitMessageAi?.ok === true}
      isGenerating={model.isGenerating}
      generateError={model.generateError}
      stagedCount={model.grouped.staged.length}
      hasPartiallyStagedChanges={model.hasPartiallyStagedChanges}
      hasUnresolvedConflicts={model.unresolvedConflicts.length > 0}
      isRemoteOperationActive={isRemoteOperationActive || model.isAbortingOperation}
      inFlightRemoteOpKind={model.inFlightRemoteOpKind}
      primaryAction={model.primaryAction}
      dropdownItems={model.dropdownItems}
      fixCommitFailureRecipe={getLaunchActionRecipe('fixCommitFailure')}
      fixPushFailureRecipe={getLaunchActionRecipe('fixPushFailure')}
      onCommitMessageChange={(value) => {
        if (!activeWorktreeId) {
          return
        }
        updateCommitDraft(value)
      }}
      onGenerate={model.handleGenerateCommitMessageClick}
      onCancelGenerate={model.handleCancelGenerate}
      onSaveLaunchActionDefault={model.saveLaunchActionDefault}
      onOpenSourceControlAiSettings={model.openSourceControlAiSettings}
      onFixCommitFailureWithAI={model.handleFixCommitFailureWithAI}
      onFixPushFailureWithAI={model.handleFixPushFailureWithAI}
      onPrimaryAction={model.handlePrimaryClick}
      onDropdownAction={model.handleActionInvoke}
    />
  )
}
