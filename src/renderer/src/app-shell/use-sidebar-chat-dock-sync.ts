import { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store/index'
import { selectAppRailVisible } from '@/components/app-rail/app-rail-layout'
import { selectWorkspaceChatDock } from './sidebar-chat-dock'

type PreviousDockSnapshot = {
  worktreeId: string | null
  activeView: string
  isDocked: boolean
  chatGroupId: string | null
  hasNonChatGroup: boolean
  activeGroupId: string | undefined
  chatTabCount: number
}

type PreDockSidebarSnapshot = {
  worktreeId: string
  sidebarOpen: boolean
  sidebarBotsSelected: boolean
}

/**
 * Automatically docks Chat into the right sidebar when files/links open, restores Chat to the
 * center when all non-chat content closes, and reveals docked Chat when a chat tab is activated.
 */
export function useSidebarChatDockSync(): void {
  const {
    appRailVisible,
    activeView,
    activeWorktreeId,
    chatGroupId,
    hasNonChatGroup,
    isDocked,
    canShowChatInSidebar,
    activeGroupId,
    chatTabCount
  } = useAppStore(
    useShallow((state) => {
      const worktreeId = state.activeWorktreeId
      const dock = selectWorkspaceChatDock(state, worktreeId)
      const chatTabs =
        worktreeId && dock.chatGroupId
          ? (state.unifiedTabsByWorktree[worktreeId] ?? []).filter(
              (tab) => tab.groupId === dock.chatGroupId
            ).length
          : 0
      return {
        appRailVisible: selectAppRailVisible(state),
        activeView: state.activeView,
        activeWorktreeId: worktreeId,
        chatGroupId: dock.chatGroupId,
        hasNonChatGroup: dock.hasNonChatGroup,
        isDocked: dock.isDocked,
        canShowChatInSidebar: dock.canShowChatInSidebar,
        activeGroupId: worktreeId ? state.activeGroupIdByWorktree[worktreeId] : undefined,
        chatTabCount: chatTabs
      }
    })
  )

  const prevRef = useRef<PreviousDockSnapshot | null>(null)
  const preDockSidebarRef = useRef<PreDockSidebarSnapshot | null>(null)

  useEffect(() => {
    const prev = prevRef.current
    prevRef.current = {
      worktreeId: activeWorktreeId,
      activeView,
      isDocked,
      chatGroupId,
      hasNonChatGroup,
      activeGroupId,
      chatTabCount
    }

    if (!appRailVisible || activeView !== 'terminal') {
      return
    }

    const store = useAppStore.getState()

    if (!prev) {
      // The first render can already contain both a file and a chat restored from the session.
      // Treat that snapshot like the file-open transition so Chat starts in the sidebar instead
      // of leaving its pane in the center split.
      if (isDocked && canShowChatInSidebar && activeWorktreeId && !store.sidebarChatSelected) {
        preDockSidebarRef.current = {
          worktreeId: activeWorktreeId,
          sidebarOpen: store.sidebarOpen,
          sidebarBotsSelected: store.sidebarBotsSelected
        }
        store.setSidebarChatSelected(true)
        if (!store.sidebarOpen) {
          store.setSidebarOpen(true)
        }
        return
      }
      if (!canShowChatInSidebar && store.sidebarChatSelected) {
        store.setSidebarChatSelected(false)
      }
      return
    }

    if (prev.worktreeId !== activeWorktreeId) {
      preDockSidebarRef.current = null
      if (!canShowChatInSidebar && store.sidebarChatSelected) {
        store.setSidebarChatSelected(false)
      }
      return
    }

    if (!activeWorktreeId) {
      return
    }

    // Files/links just opened beside chat (or first chat created beside open files): auto-dock into right sidebar.
    if (!prev.isDocked && isDocked) {
      if (!store.sidebarChatSelected) {
        preDockSidebarRef.current = {
          worktreeId: activeWorktreeId,
          sidebarOpen: store.sidebarOpen,
          sidebarBotsSelected: store.sidebarBotsSelected
        }
      }
      store.setSidebarChatSelected(true)
      if (!store.sidebarOpen) {
        store.setSidebarOpen(true)
      }
      return
    }

    // Last file/link closed while chat remains: expand chat back to fill the center and restore prior sidebar state.
    if (prev.isDocked && !isDocked && chatGroupId !== null && !hasNonChatGroup) {
      const wasShowingChat = store.sidebarChatSelected
      const saved = preDockSidebarRef.current
      preDockSidebarRef.current = null
      if (wasShowingChat) {
        store.setSidebarChatSelected(false)
        if (saved && saved.worktreeId === activeWorktreeId) {
          if (saved.sidebarBotsSelected) {
            store.setSidebarBotsSelected(true)
          }
          if (store.sidebarOpen !== saved.sidebarOpen) {
            store.setSidebarOpen(saved.sidebarOpen)
          }
        }
      }
      store.focusGroup(activeWorktreeId, chatGroupId)
      return
    }

    // While docked, creating or explicitly activating a chat tab reveals the docked Chat panel.
    if (
      isDocked &&
      chatGroupId !== null &&
      ((activeGroupId === chatGroupId && prev.activeGroupId !== chatGroupId) ||
        chatTabCount > prev.chatTabCount)
    ) {
      if (!store.sidebarChatSelected) {
        store.setSidebarChatSelected(true)
      }
      if (!store.sidebarOpen) {
        store.setSidebarOpen(true)
      }
      return
    }

    if (!canShowChatInSidebar && store.sidebarChatSelected) {
      store.setSidebarChatSelected(false)
    }
  }, [
    appRailVisible,
    activeView,
    activeWorktreeId,
    chatGroupId,
    hasNonChatGroup,
    isDocked,
    canShowChatInSidebar,
    activeGroupId,
    chatTabCount
  ])
}
