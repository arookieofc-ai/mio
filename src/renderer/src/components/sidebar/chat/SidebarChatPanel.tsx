import { Suspense, useCallback, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ChevronDown, MessageSquare, PanelRightClose, SquareTerminal } from 'lucide-react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { selectWorkspaceChatDock } from '@/app-shell/sidebar-chat-dock'
import { collapseDockedChatSidebar } from '@/components/app-rail/app-rail-navigation'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import TabGroupPanel from '@/components/tab-group/TabGroupPanel'
import { WorkspaceTabDragLayer } from '@/components/tab-group/WorkspaceTabDragLayer'
import { focusTerminalTabSurface } from '@/components/terminal-pane/input/focus/focus-terminal-tab-surface'
import { launchAgentTabShortcut } from '@/components/terminal/keyboard-shortcuts/agent-tab-shortcut-launch'
import {
  readNewAgentTabDefault,
  resolveTerminalAgentTabShortcut
} from '@/components/terminal/keyboard-shortcuts/terminal-agent-tab-shortcut'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import { getDetectionTargetIdentityForWorktree } from '@/lib/agent-session/launch/inventory/agent-detection-target-inventory'
import { useAppStore } from '@/store/index'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'

const QuickLaunchAgentMenuItems = lazy(() =>
  import('@/components/agent/launch-menu/AgentMenuItems').then((module) => ({
    default: module.QuickLaunchAgentMenuItems
  }))
)

function SidebarChatCollapseButton({ onCollapse }: { onCollapse: () => void }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={t('sidebarChat.collapse', 'Collapse chat')}
          onClick={onCollapse}
          className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
        >
          <PanelRightClose className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{t('sidebarChat.collapse', 'Collapse chat')}</TooltipContent>
    </Tooltip>
  )
}

function SidebarChatEmptyState({
  worktreeId,
  fallbackGroupId,
  onCollapse
}: {
  worktreeId: string
  fallbackGroupId: string
  onCollapse: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickerMounted = useLatchedOpen(pickerOpen)
  const defaultAgent = useAppStoreWithHostStatuses((state) =>
    readNewAgentTabDefault(state, worktreeId)
  )
  const agentLabel = defaultAgent
    ? (getAgentCatalog().find((entry) => entry.id === defaultAgent)?.label ?? defaultAgent)
    : null
  const startLabel = agentLabel
    ? t('sidebarChat.startNamedChat', 'Start {{agent}} chat', { agent: agentLabel })
    : t('sidebarChat.startChat', 'New Chat')

  const launchDefault = useCallback(() => {
    const resolved = resolveTerminalAgentTabShortcut({
      activeWorktreeId: worktreeId,
      keybindings: useAppStore.getState().keybindings,
      matchShortcut: (actionId) => actionId === 'tab.newAgent'
    })
    const detectionTarget = getDetectionTargetIdentityForWorktree(
      useAppStore.getState(),
      worktreeId
    )
    launchAgentTabShortcut(worktreeId, resolved, () => {
      const latest = useAppStore.getState()
      return (
        latest.activeWorktreeId === worktreeId &&
        getDetectionTargetIdentityForWorktree(latest, worktreeId) === detectionTarget
      )
    })
  }, [worktreeId])

  const launchTerminal = useCallback(() => {
    void useAppStore
      .getState()
      .openNewTerminalTabInActiveWorkspace(undefined, { chatPanelDocked: true })
  }, [])

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <div className="flex h-(--workspace-tab-row-height) shrink-0 items-center justify-between border-b border-border bg-tab-bar px-3">
        <span className="min-w-0 truncate text-[12px] font-medium text-foreground">
          {t('appRail.chat', 'Chat')}
        </span>
        <SidebarChatCollapseButton onCollapse={onCollapse} />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground">
          <MessageSquare className="size-4" />
        </div>
        <div className="space-y-1">
          <p className="text-[13px] font-medium text-foreground">
            {t('sidebarChat.emptyTitle', 'Chat beside your workspace')}
          </p>
          <p className="text-[12px] text-muted-foreground">
            {t(
              'sidebarChat.emptyDescription',
              'Start a chat or terminal here while files or links stay open in the center.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
          <div className="flex items-center gap-1">
            <Button type="button" size="sm" onClick={launchDefault}>
              {defaultAgent ? <AgentIcon agent={defaultAgent} size={14} /> : null}
              <span>{startLabel}</span>
            </Button>
            <DropdownMenu open={pickerOpen} onOpenChange={setPickerOpen}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label={t('components.tabGroup.splitPaneLanding.chooseAgent', 'Choose agent')}
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              {pickerMounted ? (
                <DropdownMenuContent align="end" sideOffset={6} className="w-60">
                  <Suspense fallback={null}>
                    <QuickLaunchAgentMenuItems
                      worktreeId={worktreeId}
                      groupId={fallbackGroupId}
                      dockTerminalInChatPanel={true}
                      onFocusTerminal={focusTerminalTabSurface}
                    />
                  </Suspense>
                </DropdownMenuContent>
              ) : null}
            </DropdownMenu>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={launchTerminal}>
            <SquareTerminal className="size-3.5" />
            <span>{t('sidebarChat.newTerminal', 'New Terminal')}</span>
          </Button>
        </div>
      </div>
    </div>
  )
}

export function SidebarChatPanel({ isVisible }: { isVisible: boolean }): React.JSX.Element | null {
  const worktreeId = useAppStore((state) => state.activeWorktreeId)
  const dock = useAppStore(
    useShallow((state) => selectWorkspaceChatDock(state, state.activeWorktreeId))
  )
  const focusedGroupId = useAppStore((state) =>
    worktreeId ? state.activeGroupIdByWorktree[worktreeId] : undefined
  )
  const handleCollapse = useCallback(() => collapseDockedChatSidebar(useAppStore), [])

  if (!worktreeId || !dock.canShowChatInSidebar) {
    return null
  }

  if (!dock.chatGroupId) {
    return (
      <div
        data-sidebar-chat-panel=""
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
        hidden={!isVisible}
      >
        <SidebarChatEmptyState
          worktreeId={worktreeId}
          fallbackGroupId={dock.firstNonChatGroupId ?? ''}
          onCollapse={handleCollapse}
        />
      </div>
    )
  }

  const chatGroupId = dock.chatGroupId
  return (
    <div
      data-sidebar-chat-panel=""
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
      hidden={!isVisible}
    >
      <WorkspaceTabDragLayer worktreeId={worktreeId} enabled={isVisible}>
        {({ isTabDragActive, hoveredTabInsertion, setDragRootNode }) => (
          <div ref={setDragRootNode} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <TabGroupPanel
              groupId={chatGroupId}
              worktreeId={worktreeId}
              isVisible={isVisible}
              isFocused={isVisible && focusedGroupId === chatGroupId}
              hasSplitGroups={false}
              sidebarDocked={true}
              sidebarDockedAction={<SidebarChatCollapseButton onCollapse={handleCollapse} />}
              touchesRightEdge={true}
              touchesLeftEdge={true}
              suppressLeftBorder={true}
              suppressRightBorder={true}
              reserveClosedExplorerToggleSpace={false}
              reserveCollapsedSidebarHeaderSpace={false}
              isTabDragActive={isTabDragActive}
              hoveredTabInsertion={
                hoveredTabInsertion?.groupId === chatGroupId ? hoveredTabInsertion : null
              }
            />
          </div>
        )}
      </WorkspaceTabDragLayer>
    </div>
  )
}
