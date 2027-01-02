import { createContext } from 'react'
import type {
  TabGroup,
  TabGroupLayoutNode
} from '../../../shared/workspace-layout/tab-groups/tab-types'
import { collectTabGroupLayoutGroupIds } from '../../../shared/workspace-layout/tab-groups/tab-group-moves'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../shared/workspace/identity/floating-workspace-id'
import { selectAppRailVisible } from '@/components/app-rail/app-rail-layout'
import type { AppState } from '@/store/types'
import { DEFAULT_TOOLS_PANEL_SIDE, resolveActivityBarItemSide } from './workspace-docking'

export type WorkspaceChatDockState = {
  chatGroupId: string | null
  firstNonChatGroupId: string | null
  hasNonChatGroup: boolean
  isDocked: boolean
  canShowChatInSidebar: boolean
}

export const SIDEBAR_CHAT_DEFAULT_WIDTH = 300
export const SIDEBAR_CHAT_MIN_WIDTH = 300
export const SIDEBAR_CHAT_MAX_WIDTH = 760

/** Common ancestor of the center and both tool docks, so retained panes can follow their anchors. */
export const ChatOverlayHostContext = createContext<HTMLElement | null>(null)

export function resolveWorkspaceChatDock(
  worktreeId: string | null | undefined,
  groups: readonly TabGroup[] | undefined,
  layout: TabGroupLayoutNode | undefined,
  appRailVisible: boolean
): WorkspaceChatDockState {
  if (!worktreeId || worktreeId === FLOATING_TERMINAL_WORKTREE_ID) {
    return {
      chatGroupId: null,
      firstNonChatGroupId: null,
      hasNonChatGroup: false,
      isDocked: false,
      canShowChatInSidebar: false
    }
  }
  const groupList = groups ?? []
  const layoutIds = layout ? collectTabGroupLayoutGroupIds(layout) : null
  let chatGroupId: string | null = null
  let firstNonChatGroupId: string | null = null
  for (const group of groupList) {
    if (layoutIds && !layoutIds.has(group.id)) {
      continue
    }
    if (group.isChatPanel) {
      if (chatGroupId === null) {
        chatGroupId = group.id
      }
    } else if (firstNonChatGroupId === null) {
      firstNonChatGroupId = group.id
    }
  }
  const hasNonChatGroup = firstNonChatGroupId !== null
  // Editor-first: the AI sidebar always owns chat/agent groups even when no editor files are open.
  const isDocked = appRailVisible && chatGroupId !== null
  const canShowChatInSidebar = appRailVisible
  return {
    chatGroupId,
    firstNonChatGroupId,
    hasNonChatGroup,
    isDocked,
    canShowChatInSidebar
  }
}

export function selectWorkspaceChatDock(
  state: Pick<
    AppState,
    'settings' | 'groupsByWorktree' | 'layoutByWorktree' | 'rightSidebarIsBotSurface'
  >,
  worktreeId: string | null | undefined
): WorkspaceChatDockState {
  return resolveWorkspaceChatDock(
    worktreeId,
    worktreeId ? state.groupsByWorktree[worktreeId] : undefined,
    worktreeId ? state.layoutByWorktree[worktreeId] : undefined,
    selectAppRailVisible(state) && !state.rightSidebarIsBotSurface
  )
}

export function selectDockedChatGroupId(
  state: Pick<
    AppState,
    'settings' | 'groupsByWorktree' | 'layoutByWorktree' | 'rightSidebarIsBotSurface'
  >,
  worktreeId: string | null | undefined
): string | null {
  const dock = selectWorkspaceChatDock(state, worktreeId)
  return dock.isDocked ? dock.chatGroupId : null
}

export function selectAgentTasksAvailable(state: AppState): boolean {
  return (
    selectAppRailVisible(state) &&
    state.activeView === 'terminal' &&
    Boolean(state.activeWorktreeId) &&
    state.activeWorktreeId !== FLOATING_TERMINAL_WORKTREE_ID &&
    !state.rightSidebarIsBotSurface
  )
}

export function selectAgentTasksSide(state: AppState): 'left' | 'right' {
  return state.activityBarPosition === 'side'
    ? resolveActivityBarItemSide('agent-tasks', state.activityBarSideById)
    : DEFAULT_TOOLS_PANEL_SIDE
}

export function selectChatRailPanel(state: AppState): boolean {
  if (!state.rightSidebarOpen || !selectAgentTasksAvailable(state)) {
    return false
  }
  if (state.activityBarPosition === 'top') {
    return state.rightSidebarTab === 'agent-tasks'
  }
  const side = selectAgentTasksSide(state)
  return state.rightSidebarOpenBySide[side] && state.rightSidebarTabBySide[side] === 'agent-tasks'
}

export function selectDockedChatSidebarVisible(state: AppState): boolean {
  return (
    state.sidebarChatDetailOpen &&
    selectChatRailPanel(state) &&
    selectWorkspaceChatDock(state, state.activeWorktreeId).isDocked
  )
}

export function hasVisibleLayoutGroup(
  node: TabGroupLayoutNode,
  hiddenGroupId: string | null | undefined
): boolean {
  if (!hiddenGroupId) {
    return true
  }
  if (node.type === 'leaf') {
    return node.groupId !== hiddenGroupId
  }
  return (
    hasVisibleLayoutGroup(node.first, hiddenGroupId) ||
    hasVisibleLayoutGroup(node.second, hiddenGroupId)
  )
}

export function countVisibleLayoutGroups(
  node: TabGroupLayoutNode,
  hiddenGroupId: string | null | undefined
): number {
  if (node.type === 'leaf') {
    return hiddenGroupId && node.groupId === hiddenGroupId ? 0 : 1
  }
  return (
    countVisibleLayoutGroups(node.first, hiddenGroupId) +
    countVisibleLayoutGroups(node.second, hiddenGroupId)
  )
}
