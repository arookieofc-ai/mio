import type { TabsSlice, TabSplitTarget } from './tabs-slice-contract'
import { insertSplitGroup } from './tabs-group-actions'
import { sanitizeRecentTabIds } from './tab-selection-history'
import { separateChatPanelGroups } from '../../../../../shared/workspace-layout/tab-groups/chat-panel-separation'
import { setTabChatPanelDockedInState } from '../../../../../shared/workspace-layout/tab-groups/chat-panel-tabs'
import { collectTabGroupLayoutGroupIds } from '../../../../../shared/workspace-layout/tab-groups/tab-group-moves'

type ChatPanelLayout = Pick<
  TabsSlice,
  'unifiedTabsByWorktree' | 'groupsByWorktree' | 'activeGroupIdByWorktree' | 'layoutByWorktree'
>

const CHAT_PANEL_OPS = {
  splitGroup: insertSplitGroup,
  sanitizeRecentTabIds
}

/** Separate chats into the fixed panel; the pure step lives in shared so the writer ratchet stays flat. */
export function applyDefaultChatPanelLayout(
  state: ChatPanelLayout,
  worktreeId: string
): ChatPanelLayout {
  return separateChatPanelGroups(state, worktreeId, CHAT_PANEL_OPS)
}

/** Dock or undock a terminal tab in the Chat panel; pure transition lives in shared to keep the writer ratchet flat. */
export function applyTabChatPanelDocked(
  state: ChatPanelLayout,
  worktreeId: string,
  tabId: string,
  docked: boolean
): { next: ChatPanelLayout; targetGroupId: string } | null {
  return setTabChatPanelDockedInState(state, worktreeId, tabId, docked, CHAT_PANEL_OPS)
}

export type ChatPanelCreateRouting = {
  splitTarget: TabSplitTarget | undefined
  contentGroupId: string | undefined
  chatGroupId: string | undefined
}

/** Route a new tab beside the fixed panel instead of mixing it; no-op without one. */
export function resolveChatPanelCreateRouting(
  state: ChatPanelLayout,
  worktreeId: string,
  contentType: string,
  init?: {
    targetGroupId?: string
    split?: TabSplitTarget
    activate?: boolean
    chatPanelDocked?: boolean
  }
): ChatPanelCreateRouting {
  const routing: ChatPanelCreateRouting = {
    splitTarget: undefined,
    contentGroupId: undefined,
    chatGroupId: undefined
  }
  const chatGroup = (state.groupsByWorktree[worktreeId] ?? []).find((group) => group.isChatPanel)
  if (!chatGroup || init?.split) {
    return routing
  }
  if (contentType === 'agent-session' || (contentType === 'terminal' && init?.chatPanelDocked)) {
    routing.chatGroupId = init?.targetGroupId ?? chatGroup.id
    return routing
  }
  const layoutGroupIds = collectTabGroupLayoutGroupIds(state.layoutByWorktree[worktreeId])
  routing.contentGroupId = (state.groupsByWorktree[worktreeId] ?? []).find(
    (group) => !group.isChatPanel && layoutGroupIds.has(group.id)
  )?.id
  if (!routing.contentGroupId) {
    routing.splitTarget = {
      sourceGroupId: init?.targetGroupId ?? chatGroup.id,
      splitDirection: 'left',
      activate: init?.activate ?? true
    }
  }
  return routing
}

/**
 * The chat column is no longer pinned: closing or dragging out its last chat
 * collapses the split like any other pane.
 */
export function shouldPinChatPanelColumn(): boolean {
  return false
}
