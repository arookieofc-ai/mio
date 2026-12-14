import { createContext } from 'react'
import type {
  TabGroup,
  TabGroupLayoutNode
} from '../../../shared/workspace-layout/tab-groups/tab-types'
import { collectTabGroupLayoutGroupIds } from '../../../shared/workspace-layout/tab-groups/tab-group-moves'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../shared/workspace/identity/floating-workspace-id'
import { selectAppRailVisible } from '@/components/app-rail/app-rail-layout'
import type { AppState } from '@/store/types'

export type WorkspaceChatDockState = {
  chatGroupId: string | null
  firstNonChatGroupId: string | null
  hasNonChatGroup: boolean
  isDocked: boolean
  canShowChatInSidebar: boolean
}

export const SIDEBAR_CHAT_DEFAULT_WIDTH = 420
export const SIDEBAR_CHAT_MIN_WIDTH = 300
export const SIDEBAR_CHAT_MAX_WIDTH = 760

/** Shared flex-row-reverse container so chat overlays anchor across both center and right sidebar without remounting. */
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
  const isDocked = appRailVisible && chatGroupId !== null && hasNonChatGroup
  const canShowChatInSidebar = appRailVisible && hasNonChatGroup
  return {
    chatGroupId,
    firstNonChatGroupId,
    hasNonChatGroup,
    isDocked,
    canShowChatInSidebar
  }
}

type DockSelectorState = Pick<
  AppState,
  | 'settings'
  | 'activeView'
  | 'activeWorktreeId'
  | 'sidebarOpen'
  | 'sidebarChatSelected'
  | 'groupsByWorktree'
  | 'layoutByWorktree'
>

export function selectWorkspaceChatDock(
  state: Pick<AppState, 'settings' | 'groupsByWorktree' | 'layoutByWorktree'>,
  worktreeId: string | null | undefined
): WorkspaceChatDockState {
  return resolveWorkspaceChatDock(
    worktreeId,
    worktreeId ? state.groupsByWorktree[worktreeId] : undefined,
    worktreeId ? state.layoutByWorktree[worktreeId] : undefined,
    selectAppRailVisible(state)
  )
}

export function selectDockedChatGroupId(
  state: Pick<AppState, 'settings' | 'groupsByWorktree' | 'layoutByWorktree'>,
  worktreeId: string | null | undefined
): string | null {
  const dock = selectWorkspaceChatDock(state, worktreeId)
  return dock.isDocked ? dock.chatGroupId : null
}

/** True when the right sidebar slot is owned by the docked Chat panel (only while non-chat content is open). */
export function selectChatRailPanel(state: DockSelectorState): boolean {
  if (!state.sidebarChatSelected || state.activeView !== 'terminal') {
    return false
  }
  return selectWorkspaceChatDock(state, state.activeWorktreeId).canShowChatInSidebar
}

/** True when the docked Chat panel is actually visible on screen in the right sidebar. */
export function selectDockedChatSidebarVisible(state: DockSelectorState): boolean {
  return state.sidebarOpen && selectChatRailPanel(state)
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
