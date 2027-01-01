import {
  Copy,
  FileJson,
  FolderOpen,
  LocateFixed,
  MessageSquarePlus,
  PanelTopOpen,
  Play,
  Trash2
} from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { MenuItemBlockedReason } from '@/components/ui/menu-item-blocked-reason'
import { useTranslate } from '@/i18n/use-translate'
import { AiVaultSessionSurfaceSwitchMenuItems } from './AiVaultSessionSurfaceSwitchMenuItems'
import { isAiVaultFolderWorkspaceId } from './ai-vault-session-worktree-affordances'

export function SessionActionMenuItems(props: {
  menuKind?: 'dropdown' | 'context'
  resumeDisabled: boolean
  resumeLabel: string
  resumeHidden?: boolean
  onResume: () => void
  onContinueInNewSession?: () => void
  onResumeInNewChat?: () => void
  // Offered only on rows native chat owns, where it forks: see ai-vault-session-cli-fork.
  onResumeInNewCli?: () => void
  onJumpToOriginalPane?: () => void
  showJumpToWorktree: boolean
  jumpWorkspaceId?: string | null
  onJumpToWorktree?: () => void
  // Hide resume-command copy for zero-turn sessions; it would reopen an empty conversation despite not-saved status.
  onCopyResume?: () => void
  onCopyId: () => void
  onCopyPath?: () => void
  onOpenLog?: () => void
  onRevealLog?: () => void
  onOpenCwd?: () => void
  onRevealArtifacts?: () => void
  // Null when Delete is offered; otherwise the tooltip explaining why it isn't.
  deleteBlockedReason: string | null
  onDelete?: () => void
}) {
  const {
    menuKind = 'dropdown',
    resumeHidden = false,
    onJumpToOriginalPane,
    onCopyResume,
    onOpenLog,
    onRevealLog,
    onOpenCwd,
    onRevealArtifacts,
    deleteBlockedReason,
    onDelete
  } = props
  const t = useTranslate()
  const Item = menuKind === 'context' ? ContextMenuItem : DropdownMenuItem
  const Separator = menuKind === 'context' ? ContextMenuSeparator : DropdownMenuSeparator
  const hasLocalPathActions = Boolean(onOpenLog || onRevealLog || onOpenCwd || onRevealArtifacts)
  // Why: Jump/Resume items act on this conversation; the hand-off starts a new one, so it sits apart.
  const hasItemsAboveHandOff = Boolean(
    onJumpToOriginalPane ||
    props.showJumpToWorktree ||
    !resumeHidden ||
    props.onResumeInNewChat ||
    props.onResumeInNewCli ||
    onCopyResume
  )
  const deleteLabel = t('auto.components.right.sidebar.AiVaultSessionRow.delete', 'Delete')
  return (
    <>
      {onJumpToOriginalPane ? (
        <Item onSelect={onJumpToOriginalPane}>
          <LocateFixed className="size-3.5" />
          {t(
            'auto.components.right.sidebar.AiVaultSessionRow.jumpToOriginalPane',
            'Jump to Original Pane'
          )}
        </Item>
      ) : null}
      {props.showJumpToWorktree ? (
        <Item disabled={!props.onJumpToWorktree} onSelect={props.onJumpToWorktree}>
          <PanelTopOpen className="size-3.5" />
          {isAiVaultFolderWorkspaceId(props.jumpWorkspaceId)
            ? t(
                'auto.components.right.sidebar.AiVaultSessionWorktree.jumpToFolder',
                'Jump to Folder'
              )
            : t(
                'auto.components.right.sidebar.AiVaultSessionRow.jumpToWorktree',
                'Jump to Worktree'
              )}
        </Item>
      ) : null}
      {!resumeHidden ? (
        <Item disabled={props.resumeDisabled} onSelect={props.onResume}>
          <Play className="size-3.5" />
          {props.resumeLabel}
        </Item>
      ) : null}
      <AiVaultSessionSurfaceSwitchMenuItems
        action="resume"
        menuKind={menuKind}
        tooltipSide={menuKind === 'context' ? 'right' : 'left'}
        onResumeInNewChat={props.onResumeInNewChat}
        onResumeInNewCli={props.onResumeInNewCli}
      />
      {onCopyResume ? (
        <Item onSelect={onCopyResume}>
          <Copy className="size-3.5" />
          {t(
            'auto.components.right.sidebar.AiVaultSessionRow.copyResumeCommand',
            'Copy Resume Command'
          )}
        </Item>
      ) : null}
      {props.onContinueInNewSession ? (
        <>
          {hasItemsAboveHandOff ? <Separator /> : null}
          <Item onSelect={props.onContinueInNewSession}>
            <MessageSquarePlus className="size-3.5" />
            {t('components.agentSessionContinuation.handOffToAnotherAgent', 'Hand off to agent')}
          </Item>
        </>
      ) : null}
      {hasLocalPathActions ? (
        <>
          <Separator />
          {onOpenLog ? (
            <Item onSelect={onOpenLog}>
              <FileJson className="size-3.5" />
              {t('auto.components.right.sidebar.AiVaultSessionRow.openLog', 'Open Log')}
            </Item>
          ) : null}
          {onRevealLog ? (
            <Item onSelect={onRevealLog}>
              <FolderOpen className="size-3.5" />
              {t('auto.components.right.sidebar.AiVaultSessionRow.revealLog', 'Reveal Log')}
            </Item>
          ) : null}
          {onOpenCwd ? (
            <Item onSelect={onOpenCwd}>
              <FolderOpen className="size-3.5" />
              {t(
                'auto.components.right.sidebar.AiVaultSessionRow.openWorkingDirectory',
                'Open Working Directory'
              )}
            </Item>
          ) : null}
          {onRevealArtifacts ? (
            <Item onSelect={onRevealArtifacts}>
              <FolderOpen className="size-3.5" />
              {t(
                'auto.components.right.sidebar.AiVaultSessionRow.revealArtifactsFolder',
                'Reveal Artifacts Folder'
              )}
            </Item>
          ) : null}
        </>
      ) : null}
      <Separator />
      <Item onSelect={props.onCopyId}>
        {t('auto.components.right.sidebar.AiVaultSessionRow.copySessionId', 'Copy Session ID')}
      </Item>
      {props.onCopyPath ? (
        <Item onSelect={props.onCopyPath}>
          {t('auto.components.right.sidebar.AiVaultSessionRow.copyLogPath', 'Copy Log Path')}
        </Item>
      ) : null}
      {onDelete ? (
        <>
          <Separator />
          <MenuItemBlockedReason
            reason={deleteBlockedReason}
            label={deleteLabel}
            side={menuKind === 'context' ? 'right' : 'left'}
            render={(blocked) => (
              <Item
                variant="destructive"
                {...blocked}
                onSelect={deleteBlockedReason ? undefined : onDelete}
              >
                <Trash2 className="size-3.5" />
                {deleteLabel}
              </Item>
            )}
          />
        </>
      ) : null}
    </>
  )
}
