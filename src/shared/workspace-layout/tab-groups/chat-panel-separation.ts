import type { Tab, TabGroup, TabGroupLayoutNode } from './tab-types'
import { createNonSecureContextUuid } from '../../identifiers/non-secure-context-uuid'
import { applyTabOrderSortValues } from './tab-order'

/** Whether a tab belongs in the Chat panel during automatic separation and hydration. */
export function isChatPanelTab(tab: Pick<Tab, 'contentType' | 'chatPanelDocked'>): boolean {
  return (
    tab.contentType === 'agent-session' ||
    (tab.contentType === 'terminal' && tab.chatPanelDocked === true)
  )
}

/** Window-partition slice the fixed panel separates; the runtime owns the saved layout. */
export type ChatPanelSeparationState = {
  unifiedTabsByWorktree: Record<string, Tab[]>
  groupsByWorktree: Record<string, TabGroup[]>
  activeGroupIdByWorktree: Record<string, string>
  layoutByWorktree: Record<string, TabGroupLayoutNode>
}

export type ChatPanelSplitTarget = {
  sourceGroupId: string
  splitDirection: 'left' | 'right' | 'up' | 'down'
  activate: boolean
}

export type ChatPanelSplitResult = Pick<
  ChatPanelSeparationState,
  'groupsByWorktree' | 'layoutByWorktree' | 'activeGroupIdByWorktree'
>

export type ChatPanelSeparationOps = {
  splitGroup: (
    state: ChatPanelSeparationState,
    worktreeId: string,
    target: ChatPanelSplitTarget,
    group: TabGroup
  ) => ChatPanelSplitResult
  sanitizeRecentTabIds: (recent: string[] | undefined, tabOrder: string[]) => string[]
}

/** Separate chat chrome without changing session identities or the focused content. */
export function separateChatPanelGroups(
  state: ChatPanelSeparationState,
  worktreeId: string,
  ops: ChatPanelSeparationOps
): ChatPanelSeparationState {
  let next = state
  for (const group of state.groupsByWorktree[worktreeId] ?? []) {
    const tabs = next.unifiedTabsByWorktree[worktreeId] ?? []
    const chatIds = new Set(
      tabs.filter((tab) => tab.groupId === group.id && isChatPanelTab(tab)).map((tab) => tab.id)
    )
    if (chatIds.size === 0) {
      continue
    }
    const chatOrder = group.tabOrder.filter((id) => chatIds.has(id))
    const contentOrder = group.tabOrder.filter((id) => !chatIds.has(id))
    if (contentOrder.length === 0) {
      if (!group.isChatPanel) {
        next = {
          ...next,
          groupsByWorktree: {
            ...next.groupsByWorktree,
            [worktreeId]: next.groupsByWorktree[worktreeId].map((item) =>
              item.id === group.id ? { ...item, isChatPanel: true } : item
            )
          }
        }
      }
      continue
    }
    const chatGroupId = createNonSecureContextUuid()
    const activeIsChat = group.activeTabId !== null && chatIds.has(group.activeTabId)
    const chatRecent = ops.sanitizeRecentTabIds(group.recentTabIds, chatOrder)
    const contentRecent = ops.sanitizeRecentTabIds(group.recentTabIds, contentOrder)
    const split = ops.splitGroup(
      next,
      worktreeId,
      {
        sourceGroupId: group.id,
        splitDirection: 'right',
        activate: next.activeGroupIdByWorktree[worktreeId] === group.id && activeIsChat
      },
      {
        id: chatGroupId,
        worktreeId,
        isChatPanel: true,
        activeTabId: activeIsChat ? group.activeTabId : (chatRecent.at(-1) ?? chatOrder[0]),
        tabOrder: chatOrder,
        recentTabIds: chatRecent
      }
    )
    const movedTabs = tabs.map((tab) =>
      chatIds.has(tab.id) ? { ...tab, groupId: chatGroupId } : tab
    )
    next = {
      ...next,
      ...split,
      unifiedTabsByWorktree: {
        ...next.unifiedTabsByWorktree,
        [worktreeId]: applyTabOrderSortValues(
          applyTabOrderSortValues(movedTabs, chatOrder),
          contentOrder
        )
      },
      groupsByWorktree: {
        ...split.groupsByWorktree,
        [worktreeId]: split.groupsByWorktree[worktreeId].map((item) =>
          item.id === group.id
            ? {
                ...item,
                isChatPanel: false,
                tabOrder: contentOrder,
                activeTabId:
                  !activeIsChat && group.activeTabId
                    ? group.activeTabId
                    : (contentRecent.at(-1) ?? contentOrder[0]),
                recentTabIds: contentRecent
              }
            : item
        )
      }
    }
  }
  return next
}

/** Per-worktree separation without naming the window records, for ratchet-scanned callers. */
export function separateChatPanelGroupRecords(
  tabs: Tab[],
  groups: TabGroup[],
  activeGroupId: string | undefined,
  layout: TabGroupLayoutNode | undefined,
  worktreeId: string,
  ops: ChatPanelSeparationOps
): {
  tabs: Tab[]
  groups: TabGroup[]
  activeGroupId: string | undefined
  layout: TabGroupLayoutNode | undefined
} {
  const separated = separateChatPanelGroups(
    {
      unifiedTabsByWorktree: { [worktreeId]: tabs },
      groupsByWorktree: { [worktreeId]: groups },
      activeGroupIdByWorktree: activeGroupId === undefined ? {} : { [worktreeId]: activeGroupId },
      layoutByWorktree: layout === undefined ? {} : { [worktreeId]: layout }
    },
    worktreeId,
    ops
  )
  return {
    tabs: separated.unifiedTabsByWorktree[worktreeId] ?? tabs,
    groups: separated.groupsByWorktree[worktreeId] ?? groups,
    activeGroupId: separated.activeGroupIdByWorktree[worktreeId] ?? activeGroupId,
    layout: separated.layoutByWorktree[worktreeId] ?? layout
  }
}
