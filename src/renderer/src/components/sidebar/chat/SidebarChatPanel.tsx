import { Suspense, useCallback, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  ChevronLeft,
  EllipsisVertical,
  Import,
  Minus,
  Plus,
  Settings,
  SquareTerminal
} from 'lucide-react'
import { resolveUnifiedTabLabel } from '../../../../../shared/workspace-layout/tab-groups/tab-title-resolution'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { openAgentSessionHistoryModal } from '@/components/right-sidebar/ai-vault/panel/agent-session-history-modal'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { selectWorkspaceChatDock } from '@/app-shell/sidebar-chat-dock'
import {
  collapseDockedChatSidebar,
  focusVisibleNonChatGroupIfDockedChatFocused
} from '@/components/app-rail/app-rail-navigation'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import TabGroupPanel from '@/components/tab-group/TabGroupPanel'
import { WorkspaceTabDragLayer } from '@/components/tab-group/WorkspaceTabDragLayer'
import { focusTerminalTabSurface } from '@/components/terminal-pane/input/focus/focus-terminal-tab-surface'
import { launchAgentTabShortcut } from '@/components/terminal/keyboard-shortcuts/agent-tab-shortcut-launch'
import { resolveTerminalAgentTabShortcut } from '@/components/terminal/keyboard-shortcuts/terminal-agent-tab-shortcut'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { getDetectionTargetIdentityForWorktree } from '@/lib/agent-session/launch/inventory/agent-detection-target-inventory'
import { useAppStore } from '@/store/index'

const QuickLaunchAgentMenuItems = lazy(() =>
  import('@/components/agent/launch-menu/AgentMenuItems').then((module) => ({
    default: module.QuickLaunchAgentMenuItems
  }))
)

function AgentTasksHeader({
  worktreeId,
  groupId,
  activeTitle,
  showTabs,
  onShowTabsChange,
  launchDefault,
  importSession
}: {
  worktreeId: string
  groupId: string
  activeTitle: string | null
  showTabs: boolean
  onShowTabsChange: (show: boolean) => void
  launchDefault: () => void
  importSession: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickerMounted = useLatchedOpen(pickerOpen)
  const newTask = t('sidebarChat.newTask', 'New Task…')
  const settings = t('auto.components.tab.bar.QuickLaunchButton.348a04c1ad', 'Agent settings…')
  const more = t('sidebarChat.more', 'More actions')
  const collapse = t('sidebarChat.collapse', 'Collapse agents')
  const back = t('sidebarChat.back', 'Back to tasks')

  function showTasks(): void {
    const state = useAppStore.getState()
    focusVisibleNonChatGroupIfDockedChatFocused(state)
    state.setSidebarChatDetailOpen(false)
  }

  function openAgentSettings(): void {
    const state = useAppStore.getState()
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  }

  return (
    <div className="flex h-(--workspace-tab-row-height) shrink-0 items-center pr-1.5 pl-3 text-foreground">
      {activeTitle && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="-ml-1.5"
          title={back}
          aria-label={back}
          onClick={showTasks}
        >
          <ChevronLeft className="size-4" />
        </Button>
      )}
      <span className="min-w-0 flex-1 truncate text-[length:var(--workbench-text,13px)] font-medium">
        {activeTitle ?? t('sidebarChat.agents', 'Agents')}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        title={newTask}
        aria-label={newTask}
        onClick={launchDefault}
      >
        <Plus className="size-4" strokeWidth={1.5} />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        title={settings}
        aria-label={settings}
        onClick={openAgentSettings}
      >
        <Settings className="size-3.5" strokeWidth={1.5} />
      </Button>
      <DropdownMenu open={pickerOpen} onOpenChange={setPickerOpen}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon-xs" title={more} aria-label={more}>
            <EllipsisVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        {pickerMounted && (
          <DropdownMenuContent align="end" sideOffset={6} className="w-60">
            {activeTitle && (
              <DropdownMenuCheckboxItem checked={showTabs} onCheckedChange={onShowTabsChange}>
                {t('sidebarChat.showTabs', 'Show session tabs')}
              </DropdownMenuCheckboxItem>
            )}
            <DropdownMenuItem onSelect={importSession}>
              <Import className="size-3.5" />
              {t('sidebarChat.importSession', 'Import Sessions…')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                void useAppStore
                  .getState()
                  .openNewTerminalTabInActiveWorkspace(undefined, { chatPanelDocked: true })
              }
            >
              <SquareTerminal className="size-3.5" />
              {t('sidebarChat.newTerminal', 'New Terminal')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <Suspense fallback={null}>
              <QuickLaunchAgentMenuItems
                worktreeId={worktreeId}
                groupId={groupId}
                dockTerminalInChatPanel
                onFocusTerminal={focusTerminalTabSurface}
              />
            </Suspense>
          </DropdownMenuContent>
        )}
      </DropdownMenu>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        title={collapse}
        aria-label={collapse}
        onClick={() => collapseDockedChatSidebar(useAppStore)}
      >
        <Minus className="size-4" strokeWidth={1.5} />
      </Button>
    </div>
  )
}

export function SidebarChatPanel(): React.JSX.Element | null {
  const worktreeId = useAppStore((state) => state.activeWorktreeId)
  return worktreeId ? <AgentTasks key={worktreeId} worktreeId={worktreeId} /> : null
}

function AgentTasks({ worktreeId }: { worktreeId: string }): React.JSX.Element {
  const t = useTranslate()
  const dock = useAppStore(useShallow((state) => selectWorkspaceChatDock(state, worktreeId)))
  const focusedGroupId = useAppStore((state) => state.activeGroupIdByWorktree[worktreeId])
  const detailOpen = useAppStore((state) => state.sidebarChatDetailOpen)
  const [showTabs, setShowTabs] = useState(false)
  const generatedTitles = useAppStore((state) => state.settings?.tabAutoGenerateTitle === true)
  const tasks = useAppStore(
    useShallow((state) =>
      (state.unifiedTabsByWorktree[worktreeId] ?? []).filter(
        (tab) => tab.groupId === dock.chatGroupId
      )
    )
  )
  const chatGroupId = dock.isDocked && detailOpen && tasks.length > 0 ? dock.chatGroupId : null
  const activeId = useAppStore(
    (state) =>
      state.groupsByWorktree[worktreeId]?.find((group) => group.id === chatGroupId)?.activeTabId
  )
  const fallbackTitle = t('appRail.chat', 'Chat')
  const activeTitle = chatGroupId
    ? resolveUnifiedTabLabel(
        tasks.find((tab) => tab.id === activeId),
        generatedTitles,
        fallbackTitle
      )
    : null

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
    launchAgentTabShortcut(
      worktreeId,
      resolved,
      () => {
        const latest = useAppStore.getState()
        return (
          latest.activeWorktreeId === worktreeId &&
          getDetectionTargetIdentityForWorktree(latest, worktreeId) === detectionTarget
        )
      },
      { chatPanelDocked: true }
    )
  }, [worktreeId])

  function importSession(): void {
    const state = useAppStore.getState()
    const groups = state.groupsByWorktree[worktreeId]
    const group = groups?.find((item) => item.id === (dock.chatGroupId ?? focusedGroupId))
    openAgentSessionHistoryModal({
      workspace: { worktreeId, executionHostId: state.activeWorkspaceExecutionHostId ?? undefined },
      chatTabId: group?.activeTabId ?? '',
      initialQuery: '',
      alongside: true
    })
  }

  function selectTask(tabId: string): void {
    const state = useAppStore.getState()
    state.activateTab(tabId, { worktreeId })
    state.setSidebarChatDetailOpen(dock.isDocked)
  }

  return (
    <div
      data-sidebar-chat-panel=""
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-sidebar"
    >
      <AgentTasksHeader
        worktreeId={worktreeId}
        groupId={dock.chatGroupId ?? dock.firstNonChatGroupId ?? ''}
        activeTitle={activeTitle}
        showTabs={showTabs}
        onShowTabsChange={setShowTabs}
        launchDefault={launchDefault}
        importSession={importSession}
      />
      {chatGroupId ? (
        <WorkspaceTabDragLayer worktreeId={worktreeId} enabled>
          {({ isTabDragActive, hoveredTabInsertion, setDragRootNode }) => (
            <div ref={setDragRootNode} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <TabGroupPanel
                groupId={chatGroupId}
                worktreeId={worktreeId}
                isVisible
                isFocused={focusedGroupId === chatGroupId}
                hasSplitGroups={false}
                sidebarDocked
                tabStrip={showTabs || tasks.length > 1 ? 'attached' : 'external'}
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
      ) : tasks.length > 0 ? (
        <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-1.5">
          {tasks.map((tab) => {
            const label = resolveUnifiedTabLabel(tab, generatedTitles, fallbackTitle)
            return (
              <Button
                key={tab.id}
                type="button"
                variant="ghost"
                size="sm"
                className="flex w-full justify-start"
                onClick={() => selectTask(tab.id)}
              >
                {isTuiAgent(tab.agentSessionAgent) ? (
                  <AgentIcon agent={tab.agentSessionAgent} />
                ) : (
                  <SquareTerminal className="size-3.5" />
                )}
                <span className="truncate">{label}</span>
              </Button>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center text-[length:var(--workbench-text,13px)] leading-[22px]">
          <span className="text-muted-foreground">
            {t('sidebarChat.emptyTitle', 'No agent tasks yet')}
          </span>
          <Button
            type="button"
            variant="theme-accent-link"
            size="inlineInherit"
            onClick={launchDefault}
          >
            {t('sidebarChat.newTask', 'New Task…')}
          </Button>
          <Button
            type="button"
            variant="theme-accent-link"
            size="inlineInherit"
            onClick={importSession}
          >
            {t('sidebarChat.importSession', 'Import Sessions…')}
          </Button>
        </div>
      )}
    </div>
  )
}
