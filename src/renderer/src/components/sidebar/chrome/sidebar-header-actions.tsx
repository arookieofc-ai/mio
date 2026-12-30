import React, { useCallback, useRef, useState } from 'react'
import { FolderPlus, ListTree, MessagesSquare, Plus } from 'lucide-react'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatOptionalPrimaryShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { useTranslate } from '@/i18n/use-translate'
import { openWorkspaceCreationComposerWithTourHandoff } from '../../contextual-tours/workspace-creation-tour-handoff'
import type { AddRepoDialogEntryRequest } from '../project-admission/dialog/add-repo-dialog-types'
import { AddProjectMenu } from '../project-admission/menu/AddProjectMenu'
import SidebarWorkspaceOptionsMenu from '../worktree-list/controls/SidebarWorkspaceOptionsMenu'
import { SIDEBAR_HEADER_REVEAL_ON_HOVER_CLASS } from '../sidebar-header-reveal'

function AddProjectButton({
  preserveWorkspaceBoardOpen,
  onMenuOpenChange
}: {
  preserveWorkspaceBoardOpen: boolean
  onMenuOpenChange?: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const openModal = useAppStore((s) => s.openModal)
  const label = t('auto.components.sidebar.SidebarHeader.addProject', 'Add project')
  const handleOpenEntryRequest = useCallback(
    (entryRequest: AddRepoDialogEntryRequest) => {
      openModal('add-repo', { entryRequest })
    },
    [openModal]
  )

  return (
    <AddProjectMenu
      side="bottom"
      align="start"
      tooltipLabel={label}
      tooltipSide="bottom"
      preserveWorkspaceBoardOpen={preserveWorkspaceBoardOpen}
      onOpenChange={onMenuOpenChange}
      onOpenEntryRequest={handleOpenEntryRequest}
    >
      <Button
        variant="ghost"
        size="icon-xs"
        type="button"
        className="text-muted-foreground"
        aria-label={label}
        data-workspace-board-preserve-open={preserveWorkspaceBoardOpen ? '' : undefined}
      >
        <FolderPlus className="size-3.5" strokeWidth={2.25} />
      </Button>
    </AddProjectMenu>
  )
}

function NewWorkspaceButton({
  preserveWorkspaceBoardOpen
}: {
  preserveWorkspaceBoardOpen: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const keybindings = useAppStore((s) => s.keybindings)
  // Show the primary create shortcut so aliases do not crowd the tooltip.
  const shortcutLabel = formatOptionalPrimaryShortcutLabel('workspace.create', keybindings)
  const label = t('auto.components.sidebar.SidebarHeader.92154beb7e', 'New workspace')

  const handleCreateWorkspace = useCallback(() => {
    openWorkspaceCreationComposerWithTourHandoff()
  }, [])

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          type="button"
          className="text-muted-foreground"
          aria-label={label}
          data-workspace-board-preserve-open={preserveWorkspaceBoardOpen ? '' : undefined}
          data-contextual-tour-target="workspace-create-control"
          onClick={handleCreateWorkspace}
        >
          <Plus className="size-3.5" strokeWidth={2.25} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
        {shortcutLabel ? <span className="ml-1.5 text-background/60">{shortcutLabel}</span> : null}
      </TooltipContent>
    </Tooltip>
  )
}

export function SidebarHeaderActions({
  onWorkspaceBoardMenuOpenChange,
  agentsViewActive = false,
  sessionsViewActive = false,
  activityOptionsTarget
}: {
  onWorkspaceBoardMenuOpenChange: (open: boolean) => void
  agentsViewActive?: boolean
  sessionsViewActive?: boolean
  activityOptionsTarget?: React.Ref<HTMLDivElement>
}): React.JSX.Element {
  const t = useTranslate()
  const setSidebarBody = useAppStore((s) => s.setSidebarBody)
  const viewLabel = sessionsViewActive
    ? t('auto.components.sidebar.WorktreeList.bfbedc547b', 'Worktrees')
    : t('auto.components.settings.ManageSessionsSection.a795a9552a', 'Sessions')
  const ViewIcon = sessionsViewActive ? ListTree : MessagesSquare
  const openMenusRef = useRef({ options: false, addProject: false })
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [addProjectOpen, setAddProjectOpen] = useState(false)
  const keptHintOpen = useAppStore((s) => s.worktreeCardsIntroKeptHintOpen)
  const updateMenuOpen = useCallback(
    (menu: 'options' | 'addProject', open: boolean) => {
      openMenusRef.current[menu] = open
      if (menu === 'options') {
        setOptionsOpen(open)
      } else {
        setAddProjectOpen(open)
      }
      onWorkspaceBoardMenuOpenChange(
        openMenusRef.current.options || openMenusRef.current.addProject
      )
    },
    [onWorkspaceBoardMenuOpenChange]
  )

  return (
    <div className="flex shrink-0 items-center gap-1" data-sidebar-header-actions="">
      <div
        ref={activityOptionsTarget}
        className={cn(
          'flex size-6 shrink-0 items-center',
          SIDEBAR_HEADER_REVEAL_ON_HOVER_CLASS,
          // The kept-cards hint points at this button, so it stays shown while the hint is up.
          (optionsOpen || keptHintOpen) && 'can-hover:opacity-100'
        )}
      >
        {agentsViewActive || sessionsViewActive ? null : (
          <SidebarWorkspaceOptionsMenu
            preserveWorkspaceBoardOpen
            onMenuOpenChange={(open) => updateMenuOpen('options', open)}
          />
        )}
      </div>
      {agentsViewActive ? null : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="muted-field-icon"
              size="icon-xs"
              aria-label={viewLabel}
              onClick={() => setSidebarBody(sessionsViewActive ? 'workspaces' : 'sessions')}
            >
              <ViewIcon className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {viewLabel}
          </TooltipContent>
        </Tooltip>
      )}
      <div
        className={cn(
          'flex shrink-0 items-center',
          SIDEBAR_HEADER_REVEAL_ON_HOVER_CLASS,
          addProjectOpen && 'can-hover:opacity-100'
        )}
      >
        <AddProjectButton
          preserveWorkspaceBoardOpen
          onMenuOpenChange={(open) => updateMenuOpen('addProject', open)}
        />
      </div>
      {sessionsViewActive ? null : <NewWorkspaceButton preserveWorkspaceBoardOpen />}
    </div>
  )
}
