import type { UISlice } from '@/store/slices/ui/ui-slice-contract'
import type { AppState } from '@/store/types'
import { useAppStore } from '@/store/index'
import { leaveSettingsThen } from '@/components/settings/page/settings-leave-guard'
import { isLiveEntry, isViewEntry } from '@/store/slices/ui/workspace-navigation-history'
import { selectBotsEnabled } from '@/lib/bot-feature-policy'
import { selectToolsPanelOpenOnSide } from '@/app-shell/workspace-docking'
import {
  selectBotsRailPanel,
  selectRailPageHidesWorkspaceList,
  selectWorkflowPage,
  type AppRailDestinationId
} from './app-rail-layout'
import {
  selectAgentTasksAvailable,
  selectAgentTasksSide,
  selectChatRailPanel,
  selectWorkspaceChatDock
} from '@/app-shell/sidebar-chat-dock'

type PageCloseActions = Pick<
  UISlice,
  | 'closeAgendaPage'
  | 'closeTaskPage'
  | 'closeAutomationsPage'
  | 'closeArtifactsPage'
  | 'closeSkillsPage'
  | 'closeSettingsPage'
  | 'closeActivityPage'
  | 'closeSpacePage'
  | 'closeMobilePage'
  | 'closePluginsPage'
  | 'closeWorkbenchPage'
  | 'closeArchitecturePage'
>

/** The store API the rail navigates through (the real `useAppStore`, or a fake in tests). */
export type RailNavigationStore = {
  getState: () => AppState
  setState: (partial: Pick<AppState, 'worktreeNavHistoryIndex'>) => void
}

const CLOSE_PAGE: Record<Exclude<UISlice['activeView'], 'terminal'>, keyof PageCloseActions> = {
  agenda: 'closeAgendaPage',
  tasks: 'closeTaskPage',
  automations: 'closeAutomationsPage',
  artifacts: 'closeArtifactsPage',
  architecture: 'closeArchitecturePage',
  skills: 'closeSkillsPage',
  settings: 'closeSettingsPage',
  activity: 'closeActivityPage',
  space: 'closeSpacePage',
  mobile: 'closeMobilePage',
  plugins: 'closePluginsPage',
  workbench: 'closeWorkbenchPage'
}

const DESTINATION_OPEN: Record<AppRailDestinationId, (state: AppState) => void> = {
  agenda: (state) => state.openAgendaPage(),
  tasks: (state) => state.openTaskPage(),
  architecture: (state) => state.openArchitecturePage(),
  artifacts: (state) => state.openArtifactsPage(),
  skills: (state) => state.openSkillsPage(),
  plugins: (state) => state.openPluginsPage(),
  mobile: (state) => state.openMobilePage()
}

const DESTINATION_CLOSE: Record<AppRailDestinationId, (state: AppState) => void> = {
  agenda: (state) => state.closeAgendaPage(),
  tasks: (state) => state.closeTaskPage(),
  architecture: (state) => state.closeArchitecturePage(),
  artifacts: (state) => state.closeArtifactsPage(),
  skills: (state) => state.closeSkillsPage(),
  plugins: (state) => state.closePluginsPage(),
  mobile: (state) => state.closeMobilePage()
}

/** Nearest earlier entry that is a live workspace (folder workspaces included), never a page view. */
function findPrevLiveWorkspaceHistoryIndex(state: AppState): number | null {
  for (let i = state.worktreeNavHistoryIndex - 1; i >= 0; i--) {
    const entry = state.worktreeNavHistory[i]
    if (!isViewEntry(entry) && isLiveEntry(entry, state)) {
      return i
    }
  }
  return null
}

/**
 * Leave every open page for the terminal: each page's own close runs at most once (its cleanup and history
 * rewind), then the cursor settles on the nearest earlier live workspace so Back/Forward match the terminal.
 */
export function returnToTerminalView(store: RailNavigationStore): void {
  const { getState } = store
  const closed = new Set<UISlice['activeView']>()
  let view = getState().activeView
  if (view === 'terminal') {
    return
  }
  while (view !== 'terminal' && !closed.has(view)) {
    closed.add(view)
    getState()[CLOSE_PAGE[view]]()
    view = getState().activeView
  }
  // Only a stale or cyclic previous-view chain gets here, after every page in it has already closed once.
  if (view !== 'terminal') {
    getState().setActiveView('terminal')
  }
  const state = getState()
  if (isViewEntry(state.worktreeNavHistory[state.worktreeNavHistoryIndex])) {
    const index = findPrevLiveWorkspaceHistoryIndex(state)
    if (index !== null) {
      store.setState({ worktreeNavHistoryIndex: index })
    }
  }
}

export function focusVisibleNonChatGroupIfDockedChatFocused(state: AppState): void {
  const worktreeId = state.activeWorktreeId
  if (!worktreeId) {
    return
  }
  const dock = selectWorkspaceChatDock(state, worktreeId)
  if (
    dock.isDocked &&
    dock.chatGroupId &&
    dock.firstNonChatGroupId &&
    state.activeGroupIdByWorktree[worktreeId] === dock.chatGroupId
  ) {
    state.focusGroup(worktreeId, dock.firstNonChatGroupId)
  }
}

export function isWorkspacesRailItemActive(state: AppState): boolean {
  return (
    state.activeView === 'terminal' &&
    state.sidebarBody !== 'agents' &&
    !state.agentDashboardDrawerOpen &&
    !selectToolsPanelOpenOnSide(state, 'left') &&
    !selectBotsRailPanel(state)
  )
}

/** Re-clicking an active Workspaces toggles the list; from anywhere else it returns to the list and never collapses it. */
export function activateWorkspacesRailItem(store: RailNavigationStore): void {
  const { getState } = store
  if (isWorkspacesRailItemActive(getState())) {
    getState().toggleSidebar()
    return
  }
  returnToTerminalView(store)
  focusVisibleNonChatGroupIfDockedChatFocused(getState())
  if (selectToolsPanelOpenOnSide(getState(), 'left')) {
    getState().setRightSidebarSideOpen('left', false)
  }
  if (getState().sidebarBotsSelected) {
    getState().setSidebarBotsSelected(false)
  }
  if (getState().sidebarBody === 'agents') {
    getState().setSidebarBody('sessions')
  }
  if (getState().agentDashboardDrawerOpen) {
    getState().setAgentDashboardDrawerOpen(false)
  }
  if (!getState().sidebarOpen) {
    getState().setSidebarOpen(true)
  }
}

export function collapseDockedChatSidebar(store: RailNavigationStore): void {
  const state = store.getState()
  if (!selectChatRailPanel(state)) {
    return
  }
  focusVisibleNonChatGroupIfDockedChatFocused(state)
  if (state.activityBarPosition === 'top') {
    state.setRightSidebarOpen(false)
  } else {
    state.setRightSidebarSideOpen(selectAgentTasksSide(state), false)
  }
}

export function showAgentTasks(state: AppState, showDetail: boolean): void {
  if (!selectAgentTasksAvailable(state)) {
    return
  }
  if (!selectChatRailPanel(state)) {
    state.setRightSidebarSideTab(selectAgentTasksSide(state), 'agent-tasks')
  }
  state.setSidebarChatDetailOpen(showDetail)
}

export function toggleTerminalChatSidebarDock(
  store: RailNavigationStore,
  tabId: string,
  docked: boolean
): boolean {
  const changed = store.getState().setTabChatPanelDocked(tabId, docked)
  const state = store.getState()
  if (changed && docked && selectWorkspaceChatDock(state, state.activeWorktreeId).isDocked) {
    showAgentTasks(state, true)
  }
  return changed
}

export function activateChatRailItem(store: RailNavigationStore): void {
  const wasTerminalView = store.getState().activeView === 'terminal'
  if (!wasTerminalView) {
    returnToTerminalView(store)
  }
  const state = store.getState()
  const worktreeId = state.activeWorktreeId
  const dock = selectWorkspaceChatDock(state, worktreeId)
  if (wasTerminalView && selectChatRailPanel(state)) {
    collapseDockedChatSidebar(store)
    return
  }
  if (dock.canShowChatInSidebar) {
    showAgentTasks(state, dock.isDocked)
  }
  if (worktreeId && dock.chatGroupId) {
    state.focusGroup(worktreeId, dock.chatGroupId)
  }
}

export function activateBotsRailItem(store: RailNavigationStore): void {
  const { getState } = store
  const state = getState()
  if (!selectBotsEnabled(state)) {
    return
  }
  if (state.activeView === 'terminal' && selectBotsRailPanel(state)) {
    state.toggleSidebar()
    return
  }
  returnToTerminalView(store)
  focusVisibleNonChatGroupIfDockedChatFocused(getState())
  getState().setSidebarBotsSelected(true)
  if (!getState().sidebarOpen) {
    getState().setSidebarOpen(true)
  }
}

export function activateWorkbenchRailItem(store: RailNavigationStore): void {
  const state = store.getState()
  if (selectWorkflowPage(state)) {
    state.toggleSidebar()
    return
  }
  if (state.activeView === 'settings') {
    state.closeSettingsPage()
  }
  store.getState().openWorkbenchPage()
  if (!store.getState().sidebarOpen) {
    store.getState().setSidebarOpen(true)
  }
}

/** Open a page destination, or close it when the same navigation item is clicked again. */
export function activateRailDestination(id: AppRailDestinationId): void {
  navigateFromRail(() => {
    if (useAppStore.getState().activeView === 'settings') {
      useAppStore.getState().closeSettingsPage()
    }
    const state = useAppStore.getState()
    if (state.activeView === id) {
      DESTINATION_CLOSE[id](state)
      return
    }
    DESTINATION_OPEN[id](state)
  })
}

/**
 * On a rail page or the Bots pane, commands about the workspace list (the sidebar toggle, Cmd+B, the Agent Dashboard and the
 * Workspace Board) go to Workspaces with the list showing, then run `action`. Returns false anywhere else, so the
 * caller does what it always did. The store writes land before `action`, so a board or drawer it opens commits with
 * the list already showing and never sees the collapsed list close it.
 */
export function showWorkspaceListThen(store: RailNavigationStore, action?: () => void): boolean {
  if (!listHiddenByRailPage(store.getState())) {
    return false
  }
  activateWorkspacesRailItem(store)
  action?.()
  return true
}

/** Workspace shortcuts must not act on rows hidden by another rail destination. */
export function listHiddenByRailPage(state = useAppStore.getState()): boolean {
  return (
    selectWorkflowPage(state) ||
    selectRailPageHidesWorkspaceList(state) ||
    selectBotsRailPanel(state)
  )
}

/** Every rail exit from Settings goes through Settings' discard check; Cancel leaves everything as it was. */
export function navigateFromRail(intent: () => void): void {
  void leaveSettingsThen(() => useAppStore.getState().activeView === 'settings', intent)
}
