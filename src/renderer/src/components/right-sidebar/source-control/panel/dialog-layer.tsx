import React from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { BaseRefPicker } from '@/components/source-control/BaseRefPicker'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { SourceControlAgentActionDialog } from '../ai/SourceControlAgentActionDialog'
import { SourceControlTextGenerationDialog } from '../ai/text-generation-dialog'
import { SourceControlDiscardDialog } from '../commit/discard-dialog'

type AgentDialogProps = React.ComponentProps<typeof SourceControlAgentActionDialog>
type BaseRefPickerProps = React.ComponentProps<typeof BaseRefPicker>
type DiscardDialogProps = React.ComponentProps<typeof SourceControlDiscardDialog>
type TextGenerationDialogProps = React.ComponentProps<typeof SourceControlTextGenerationDialog>

export function SourceControlDialogLayer(props: {
  clearNotesOpen: boolean
  clearNotesDescription: string
  clearNotesCount: number
  isClearingNotes: boolean
  onDismissClearNotes: () => void
  onConfirmClearNotes: () => void
  pendingDiscard: DiscardDialogProps['pendingDiscard']
  onCancelDiscard: DiscardDialogProps['onCancel']
  onConfirmDiscard: DiscardDialogProps['onConfirm']
  baseRefDialogOpen: boolean
  onBaseRefDialogOpenChange: (open: boolean) => void
  baseRefHostId?: BaseRefPickerProps['hostId']
  baseRefRepoId: string
  pickerBaseRef: BaseRefPickerProps['currentBaseRef']
  onSelectBaseRef: BaseRefPickerProps['onSelect']
  onUsePrimaryBaseRef: NonNullable<BaseRefPickerProps['onUsePrimary']>
  sourceControlAiActionsVisible: boolean
  resolveConflictsEditor: Partial<AgentDialogProps>
  resolveConflictsComposerOpen: boolean
  recoveryContext?: AgentDialogProps['recoveryContext']
  onResolveConflictsComposerOpenChange: AgentDialogProps['onOpenChange']
  resolveConflictsPrompt: string
  worktreeId: AgentDialogProps['worktreeId']
  groupId: AgentDialogProps['groupId']
  connectionId: AgentDialogProps['connectionId']
  repoId: AgentDialogProps['repoId']
  launchPlatform: AgentDialogProps['launchPlatform']
  savedResolveConflictsAgentId: AgentDialogProps['savedAgentId']
  savedResolveConflictsCommandInputTemplate: AgentDialogProps['savedCommandInputTemplate']
  savedResolveConflictsAgentArgs: AgentDialogProps['savedAgentArgs']
  onSaveAgentDefault: AgentDialogProps['onSaveAgentDefault']
  onOpenSourceControlAiSettings: AgentDialogProps['onOpenSettings']
  commitGenerationDialogOpen: boolean
  onCommitGenerationDialogOpenChange: TextGenerationDialogProps['onOpenChange']
  pullRequestGenerationDialogOpen: boolean
  onPullRequestGenerationDialogOpenChange: TextGenerationDialogProps['onOpenChange']
  settings: TextGenerationDialogProps['settings']
  repo: TextGenerationDialogProps['repo']
  discoveryHostKey: string
  linkedIssue: TextGenerationDialogProps['linkedIssue']
  onGenerateCommitMessage: TextGenerationDialogProps['onGenerate']
  onSaveCommitMessageDefaults: TextGenerationDialogProps['onSaveDefaults']
  onGeneratePullRequestFields: TextGenerationDialogProps['onGenerate']
  onSavePullRequestDefaults: TextGenerationDialogProps['onSaveDefaults']
}): React.JSX.Element {
  const {
    clearNotesDescription,
    clearNotesCount,
    isClearingNotes,
    onDismissClearNotes,
    sourceControlAiActionsVisible
  } = props
  const t = useTranslate()
  return (
    <>
      <Dialog
        open={props.clearNotesOpen}
        onOpenChange={(open) => {
          if (!open && !isClearingNotes) {
            onDismissClearNotes()
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {t('auto.components.right.sidebar.SourceControl.574d2f4413', 'Clear Notes')}
            </DialogTitle>
            <DialogDescription className="text-xs">{clearNotesDescription}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onDismissClearNotes}
              disabled={isClearingNotes}
            >
              {t('auto.components.right.sidebar.SourceControl.05bb8f4a48', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={props.onConfirmClearNotes}
              disabled={isClearingNotes || clearNotesCount === 0}
            >
              <Trash2 className="size-4" />
              {t('auto.components.right.sidebar.SourceControl.574d2f4413', 'Clear Notes')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SourceControlDiscardDialog
        pendingDiscard={props.pendingDiscard}
        onCancel={props.onCancelDiscard}
        onConfirm={props.onConfirmDiscard}
      />

      <Dialog open={props.baseRefDialogOpen} onOpenChange={props.onBaseRefDialogOpenChange}>
        <DialogContent className="flex max-h-[min(85vh,36rem)] max-w-xl flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-sm">
              {t('auto.components.right.sidebar.SourceControl.476b77745b', 'Change Base Ref')}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t(
                'auto.components.right.sidebar.SourceControl.c9ad22888e',
                'Pick the branch compare target for this repository.'
              )}
            </DialogDescription>
          </DialogHeader>
          {/* Why: overflow clips the search field's 3px focus ring; -m-1/p-1 makes room without shifting it. */}
          <div className="-m-1 min-h-0 overflow-y-auto p-1 scrollbar-sleek">
            <BaseRefPicker
              repoId={props.baseRefRepoId}
              hostId={props.baseRefHostId}
              currentBaseRef={props.pickerBaseRef}
              onSelect={props.onSelectBaseRef}
              onUsePrimary={props.onUsePrimaryBaseRef}
            />
          </div>
        </DialogContent>
      </Dialog>

      <SourceControlAgentActionDialog
        open={sourceControlAiActionsVisible && props.resolveConflictsComposerOpen}
        onOpenChange={props.onResolveConflictsComposerOpenChange}
        actionId="resolveConflicts"
        recoveryContext={props.recoveryContext}
        title={t(
          'auto.components.right.sidebar.SourceControl.19652ddd76',
          'Resolve Conflicts With AI'
        )}
        description={t(
          'auto.components.right.sidebar.SourceControl.901140f47d',
          'Review and edit the full command input before starting an agent.'
        )}
        baseCommandInput={props.resolveConflictsPrompt}
        worktreeId={props.worktreeId}
        groupId={props.groupId}
        connectionId={props.connectionId}
        repoId={props.repoId}
        promptDelivery="submit-after-ready"
        launchPlatform={props.launchPlatform}
        launchSource="conflict_resolution"
        savedAgentId={props.savedResolveConflictsAgentId}
        savedCommandInputTemplate={props.savedResolveConflictsCommandInputTemplate}
        savedAgentArgs={props.savedResolveConflictsAgentArgs}
        onSaveAgentDefault={props.onSaveAgentDefault}
        onOpenSettings={props.onOpenSourceControlAiSettings}
        {...props.resolveConflictsEditor}
        onLaunched={(backgroundWorkspaceId) =>
          !backgroundWorkspaceId &&
          toast.success(
            t(
              'auto.components.right.sidebar.SourceControl.e48caaf0dd',
              'Started an AI agent for the conflicts.'
            )
          )
        }
      />
      <SourceControlTextGenerationDialog
        open={sourceControlAiActionsVisible && props.commitGenerationDialogOpen}
        onOpenChange={props.onCommitGenerationDialogOpenChange}
        actionId="commitMessage"
        title={t(
          'auto.components.right.sidebar.SourceControl.6b122529d4',
          'Generate Commit Message'
        )}
        description={t(
          'auto.components.right.sidebar.SourceControl.f4c766f1ca',
          'Choose the agent and command template for this run.'
        )}
        generateLabel={t('auto.components.right.sidebar.SourceControl.aee92f8684', 'Generate')}
        settings={props.settings}
        repo={props.repo}
        discoveryHostKey={props.discoveryHostKey}
        linkedIssue={props.linkedIssue}
        onGenerate={props.onGenerateCommitMessage}
        onSaveDefaults={props.onSaveCommitMessageDefaults}
      />
      <SourceControlTextGenerationDialog
        open={sourceControlAiActionsVisible && props.pullRequestGenerationDialogOpen}
        onOpenChange={props.onPullRequestGenerationDialogOpenChange}
        actionId="pullRequest"
        title={t(
          'auto.components.right.sidebar.SourceControl.1a6a6e0bc5',
          'Generate Hosted Review Details'
        )}
        description={t(
          'auto.components.right.sidebar.SourceControl.f4c766f1ca',
          'Choose the agent and command template for this run.'
        )}
        generateLabel={t('auto.components.right.sidebar.SourceControl.aee92f8684', 'Generate')}
        settings={props.settings}
        repo={props.repo}
        discoveryHostKey={props.discoveryHostKey}
        linkedIssue={props.linkedIssue}
        onGenerate={props.onGeneratePullRequestFields}
        onSaveDefaults={props.onSavePullRequestDefaults}
      />
    </>
  )
}
