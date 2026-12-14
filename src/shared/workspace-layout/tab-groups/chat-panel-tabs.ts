import { createNonSecureContextUuid } from '../../identifiers/non-secure-context-uuid'
import { collapseWorktreeGroupLayout } from './tab-group-layout-tree'
import { applyTabOrderSortValues, dedupeTabOrder } from './tab-order'
import type { Tab, TabContentType, TabGroup } from './tab-types'
import {
  separateChatPanelGroups,
  type ChatPanelSeparationOps,
  type ChatPanelSeparationState
} from './chat-panel-separation'

/** Content types allowed inside the docked Chat panel (native chats and CLI/agent terminals). */
export function canLiveInChatPanel(contentType: TabContentType): boolean {
  return contentType === 'agent-session' || contentType === 'terminal'
}

/** Whether a tab belongs in the Chat panel during automatic separation and hydration. */
export function isChatPanelTab(tab: Pick<Tab, 'contentType' | 'chatPanelDocked'>): boolean {
  return (
    tab.contentType === 'agent-session' ||
    (tab.contentType === 'terminal' && tab.chatPanelDocked === true)
  )
}

/** Update a terminal tab's `chatPanelDocked` flag without mutating non-terminal tabs. */
export function withTerminalChatPanelDocked(tab: Tab, docked: boolean): Tab {
  if (tab.contentType !== 'terminal') {
    return tab
  }
  if (docked) {
    return tab.chatPanelDocked === true ? tab : { ...tab, chatPanelDocked: true }
  }
  if (!tab.chatPanelDocked) {
    return tab
  }
  const { chatPanelDocked: _cleared, ...rest } = tab
  return rest
}

function pushRecent(recent: readonly string[], tabId: string): string[] {
  return [...recent.filter((id) => id !== tabId), tabId]
}

function moveTabBetweenGroups(
  state: ChatPanelSeparationState,
  worktreeId: string,
  tabId: string,
  sourceGroup: TabGroup,
  targetGroup: TabGroup,
  ops: ChatPanelSeparationOps
): ChatPanelSeparationState {
  const sourceOrder = dedupeTabOrder(sourceGroup.tabOrder.filter((id) => id !== tabId))
  const targetOrder = dedupeTabOrder([...targetGroup.tabOrder.filter((id) => id !== tabId), tabId])
  const sourceRecent = ops.sanitizeRecentTabIds(
    (sourceGroup.recentTabIds ?? []).filter((id) => id !== tabId),
    sourceOrder
  )
  const targetRecent = pushRecent(
    ops.sanitizeRecentTabIds(targetGroup.recentTabIds, targetOrder),
    tabId
  )
  let nextGroups = (state.groupsByWorktree[worktreeId] ?? []).map((group) => {
    if (group.id === sourceGroup.id) {
      return {
        ...group,
        tabOrder: sourceOrder,
        recentTabIds: sourceRecent,
        activeTabId:
          group.activeTabId === tabId
            ? (sourceRecent.at(-1) ?? sourceOrder[0] ?? null)
            : group.activeTabId
      }
    }
    if (group.id === targetGroup.id) {
      return {
        ...group,
        tabOrder: targetOrder,
        recentTabIds: targetRecent,
        activeTabId: tabId
      }
    }
    return group
  })

  let nextLayout = state.layoutByWorktree[worktreeId]
  let nextActiveGroupId = targetGroup.id
  if (sourceOrder.length === 0) {
    nextGroups = nextGroups.filter((group) => group.id !== sourceGroup.id)
    if (nextLayout) {
      const collapsed = collapseWorktreeGroupLayout(
        nextLayout,
        nextActiveGroupId,
        sourceGroup.id,
        targetGroup.id
      )
      nextLayout = collapsed.layout ?? nextLayout
      nextActiveGroupId = collapsed.activeGroupId ?? targetGroup.id
    }
  }

  const movedTabs = (state.unifiedTabsByWorktree[worktreeId] ?? []).map((tab) =>
    tab.id === tabId ? { ...tab, groupId: targetGroup.id } : tab
  )
  return {
    ...state,
    unifiedTabsByWorktree: {
      ...state.unifiedTabsByWorktree,
      [worktreeId]: applyTabOrderSortValues(
        applyTabOrderSortValues(movedTabs, sourceOrder),
        targetOrder
      )
    },
    groupsByWorktree: {
      ...state.groupsByWorktree,
      [worktreeId]: nextGroups
    },
    activeGroupIdByWorktree: {
      ...state.activeGroupIdByWorktree,
      [worktreeId]: nextActiveGroupId
    },
    ...(nextLayout
      ? {
          layoutByWorktree: {
            ...state.layoutByWorktree,
            [worktreeId]: nextLayout
          }
        }
      : {})
  }
}

function markSingleGroupChatPanel(
  state: ChatPanelSeparationState,
  worktreeId: string,
  groupId: string,
  tabId: string,
  isChatPanel: boolean
): { next: ChatPanelSeparationState; targetGroupId: string } {
  return {
    next: {
      ...state,
      groupsByWorktree: {
        ...state.groupsByWorktree,
        [worktreeId]: (state.groupsByWorktree[worktreeId] ?? []).map((group) =>
          group.id === groupId ? { ...group, isChatPanel, activeTabId: tabId } : group
        )
      },
      activeGroupIdByWorktree: {
        ...state.activeGroupIdByWorktree,
        [worktreeId]: groupId
      }
    },
    targetGroupId: groupId
  }
}

/** Dock or undock a terminal tab in the workspace's Chat panel without remounting its PTY. */
export function setTabChatPanelDockedInState(
  state: ChatPanelSeparationState,
  worktreeId: string,
  tabId: string,
  docked: boolean,
  ops: ChatPanelSeparationOps
): { next: ChatPanelSeparationState; targetGroupId: string } | null {
  const tabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  const tab = tabs.find((candidate) => candidate.id === tabId)
  if (!tab || tab.contentType !== 'terminal') {
    return null
  }
  const groups = state.groupsByWorktree[worktreeId] ?? []
  const sourceGroup = groups.find((group) => group.id === tab.groupId)
  if (!sourceGroup) {
    return null
  }
  if (docked && tab.chatPanelDocked === true && sourceGroup.isChatPanel === true) {
    return null
  }
  if (!docked && !tab.chatPanelDocked && !sourceGroup.isChatPanel) {
    return null
  }

  const updatedTabs = tabs.map((candidate) =>
    candidate.id === tabId ? withTerminalChatPanelDocked(candidate, docked) : candidate
  )
  const withFlag: ChatPanelSeparationState = {
    ...state,
    unifiedTabsByWorktree: { ...state.unifiedTabsByWorktree, [worktreeId]: updatedTabs }
  }

  if (docked) {
    const existingChatGroup = groups.find(
      (group) => group.isChatPanel && group.id !== sourceGroup.id
    )
    if (existingChatGroup) {
      return {
        next: moveTabBetweenGroups(
          withFlag,
          worktreeId,
          tabId,
          sourceGroup,
          existingChatGroup,
          ops
        ),
        targetGroupId: existingChatGroup.id
      }
    }
    if (sourceGroup.tabOrder.length <= 1) {
      return markSingleGroupChatPanel(withFlag, worktreeId, sourceGroup.id, tabId, true)
    }
    const separated = separateChatPanelGroups(withFlag, worktreeId, ops)
    const chatGroup = (separated.groupsByWorktree[worktreeId] ?? []).find(
      (group) => group.isChatPanel && group.tabOrder.includes(tabId)
    )
    if (!chatGroup) {
      return null
    }
    return {
      next: {
        ...separated,
        groupsByWorktree: {
          ...separated.groupsByWorktree,
          [worktreeId]: (separated.groupsByWorktree[worktreeId] ?? []).map((group) =>
            group.id === chatGroup.id
              ? {
                  ...group,
                  activeTabId: tabId,
                  recentTabIds: pushRecent(
                    ops.sanitizeRecentTabIds(group.recentTabIds, group.tabOrder),
                    tabId
                  )
                }
              : group
          )
        },
        activeGroupIdByWorktree: {
          ...separated.activeGroupIdByWorktree,
          [worktreeId]: chatGroup.id
        }
      },
      targetGroupId: chatGroup.id
    }
  }

  const existingContentGroup = groups.find(
    (group) => !group.isChatPanel && group.id !== sourceGroup.id
  )
  if (existingContentGroup) {
    return {
      next: moveTabBetweenGroups(
        withFlag,
        worktreeId,
        tabId,
        sourceGroup,
        existingContentGroup,
        ops
      ),
      targetGroupId: existingContentGroup.id
    }
  }
  if (sourceGroup.tabOrder.length <= 1) {
    return markSingleGroupChatPanel(withFlag, worktreeId, sourceGroup.id, tabId, false)
  }

  const newGroupId = createNonSecureContextUuid()
  const remainingOrder = dedupeTabOrder(sourceGroup.tabOrder.filter((id) => id !== tabId))
  const remainingRecent = ops.sanitizeRecentTabIds(
    (sourceGroup.recentTabIds ?? []).filter((id) => id !== tabId),
    remainingOrder
  )
  const split = ops.splitGroup(
    withFlag,
    worktreeId,
    { sourceGroupId: sourceGroup.id, splitDirection: 'left', activate: true },
    {
      id: newGroupId,
      worktreeId,
      isChatPanel: false,
      activeTabId: tabId,
      tabOrder: [tabId],
      recentTabIds: [tabId]
    }
  )
  const movedTabs = updatedTabs.map((candidate) =>
    candidate.id === tabId ? { ...candidate, groupId: newGroupId } : candidate
  )
  return {
    next: {
      ...withFlag,
      ...split,
      unifiedTabsByWorktree: {
        ...withFlag.unifiedTabsByWorktree,
        [worktreeId]: applyTabOrderSortValues(applyTabOrderSortValues(movedTabs, remainingOrder), [
          tabId
        ])
      },
      groupsByWorktree: {
        ...split.groupsByWorktree,
        [worktreeId]: (split.groupsByWorktree[worktreeId] ?? []).map((group) =>
          group.id === sourceGroup.id
            ? {
                ...group,
                tabOrder: remainingOrder,
                recentTabIds: remainingRecent,
                activeTabId:
                  group.activeTabId === tabId
                    ? (remainingRecent.at(-1) ?? remainingOrder[0] ?? null)
                    : group.activeTabId
              }
            : group
        )
      }
    },
    targetGroupId: newGroupId
  }
}
