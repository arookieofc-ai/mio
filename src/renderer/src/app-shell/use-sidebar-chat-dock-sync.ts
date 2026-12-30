import { useLayoutEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store/index'
import {
  collapseDockedChatSidebar,
  focusVisibleNonChatGroupIfDockedChatFocused,
  showAgentTasks
} from '@/components/app-rail/app-rail-navigation'
import {
  selectAgentTasksAvailable,
  selectChatRailPanel,
  selectWorkspaceChatDock
} from './sidebar-chat-dock'

export function useSidebarChatDockSync(): void {
  const snapshot = useAppStore(
    useShallow((state) => {
      const worktreeId = state.activeWorktreeId
      const dock = selectWorkspaceChatDock(state, worktreeId)
      const group =
        worktreeId && dock.chatGroupId
          ? state.groupsByWorktree[worktreeId]?.find((item) => item.id === dock.chatGroupId)
          : undefined
      return {
        worktreeId,
        available: selectAgentTasksAvailable(state),
        open: selectChatRailPanel(state),
        docked: dock.isDocked,
        chatGroupId: dock.chatGroupId,
        focused: Boolean(
          worktreeId && group && state.activeGroupIdByWorktree[worktreeId] === group.id
        ),
        chatTabId: group?.activeTabId,
        chatTabCount: group?.tabOrder.length ?? 0
      }
    })
  )
  const previous = useRef<typeof snapshot | null>(null)
  useLayoutEffect(() => {
    const prev = previous.current
    previous.current = snapshot
    const { worktreeId, available, open, docked, chatGroupId, focused, chatTabId, chatTabCount } =
      snapshot
    if (!available || !worktreeId) {
      return
    }
    const state = useAppStore.getState()
    if (prev?.worktreeId !== worktreeId || !prev.available) {
      if (docked && (focused || (!prev && !state.rightSidebarOpen))) {
        showAgentTasks(state, focused)
      } else if (prev?.worktreeId !== worktreeId) {
        state.setSidebarChatDetailOpen(false)
      }
      return
    }
    if (prev.open && !open) {
      focusVisibleNonChatGroupIfDockedChatFocused(state)
      state.setSidebarChatDetailOpen(false)
      return
    }
    if (prev.docked && !docked) {
      state.setSidebarChatDetailOpen(false)
      if (chatGroupId) {
        // Closing the last file returns the live chat to the center.
        collapseDockedChatSidebar(useAppStore)
        state.focusGroup(worktreeId, chatGroupId)
      }
      return
    }
    if (
      docked &&
      (!prev.docked ||
        chatTabCount > prev.chatTabCount ||
        (focused && (!prev.focused || chatTabId !== prev.chatTabId)))
    ) {
      showAgentTasks(state, true)
    }
  }, [snapshot])
}
