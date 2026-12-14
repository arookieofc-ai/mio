import { describe, expect, it, vi } from 'vitest'
import { createTabsSliceMockApi } from '@/store/slices/tabs/tabs-slice-test-harness'
import { createTestStore, seedStore } from '@/store/testing/app-store-test-fixture'
import { getDefaultSettings } from '../../../shared/mio-profiles/constants'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../shared/workspace/identity/floating-workspace-id'
import {
  activateChatRailItem,
  activateWorkspacesRailItem,
  collapseDockedChatSidebar,
  isWorkspacesRailItemActive
} from '@/components/app-rail/app-rail-navigation'
import {
  countVisibleLayoutGroups,
  hasVisibleLayoutGroup,
  selectChatRailPanel,
  selectDockedChatGroupId,
  selectWorkspaceChatDock
} from './sidebar-chat-dock'

vi.mock('sonner', () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }))
createTabsSliceMockApi()

function createRailWorkspaceStore(worktreeId = 'folder:project') {
  const store = createTestStore()
  const baseSettings = store.getState().settings ?? getDefaultSettings('/fixture-home')
  seedStore(store, {
    activeWorktreeId: worktreeId,
    activeView: 'terminal',
    sidebarOpen: true,
    settings: { ...baseSettings, experimentalAppRail: true }
  })
  return { store, worktreeId }
}

describe('sidebar chat docking state machine', () => {
  it('keeps chat expanded in the center when no non-chat tabs are open, and docks once a file opens', () => {
    const { store, worktreeId } = createRailWorkspaceStore()
    const chat = store.getState().createUnifiedTab(worktreeId, 'agent-session', {
      id: 'chat-1',
      entityId: 'session-1',
      agentSessionAgent: 'codex'
    })

    const centerDock = selectWorkspaceChatDock(store.getState(), worktreeId)
    expect(centerDock).toMatchObject({
      chatGroupId: chat.groupId,
      hasNonChatGroup: false,
      isDocked: false,
      canShowChatInSidebar: false
    })
    expect(selectDockedChatGroupId(store.getState(), worktreeId)).toBeNull()
    expect(selectChatRailPanel(store.getState())).toBe(false)

    const file = store.getState().createUnifiedTab(worktreeId, 'editor', { id: 'file-1' })
    const docked = selectWorkspaceChatDock(store.getState(), worktreeId)
    expect(docked).toMatchObject({
      chatGroupId: chat.groupId,
      firstNonChatGroupId: file.groupId,
      hasNonChatGroup: true,
      isDocked: true,
      canShowChatInSidebar: true
    })
    expect(selectDockedChatGroupId(store.getState(), worktreeId)).toBe(chat.groupId)

    const layout = store.getState().layoutByWorktree[worktreeId]
    expect(countVisibleLayoutGroups(layout, chat.groupId)).toBe(1)
    expect(hasVisibleLayoutGroup(layout, chat.groupId)).toBe(true)

    // Closing the last file undocks chat so it fills the center again.
    store.getState().closeUnifiedTab(file.id)
    expect(selectWorkspaceChatDock(store.getState(), worktreeId)).toMatchObject({
      chatGroupId: chat.groupId,
      hasNonChatGroup: false,
      isDocked: false,
      canShowChatInSidebar: false
    })
  })

  it('toggles chat sidebar via AppRail and moves focus back to center content on collapse or rail switch', () => {
    const { store, worktreeId } = createRailWorkspaceStore()
    const chat = store.getState().createUnifiedTab(worktreeId, 'agent-session', {
      id: 'chat-1',
      entityId: 'session-1',
      agentSessionAgent: 'codex'
    })
    const file = store.getState().createUnifiedTab(worktreeId, 'editor', { id: 'file-1' })

    activateChatRailItem(store)
    expect(selectChatRailPanel(store.getState())).toBe(true)
    expect(store.getState().sidebarOpen).toBe(true)
    expect(store.getState().activeGroupIdByWorktree[worktreeId]).toBe(chat.groupId)
    expect(isWorkspacesRailItemActive(store.getState())).toBe(false)

    // Re-clicking Chat collapses the sidebar and shifts focus back to the visible file group.
    activateChatRailItem(store)
    expect(store.getState().sidebarOpen).toBe(false)
    expect(store.getState().activeGroupIdByWorktree[worktreeId]).toBe(file.groupId)

    // Clicking Chat again re-opens the docked Chat panel and restores chat focus.
    activateChatRailItem(store)
    expect(store.getState().sidebarOpen).toBe(true)
    expect(selectChatRailPanel(store.getState())).toBe(true)
    expect(store.getState().activeGroupIdByWorktree[worktreeId]).toBe(chat.groupId)

    // Switching to Workspaces leaves Chat and focuses the center file group.
    activateWorkspacesRailItem(store)
    expect(selectChatRailPanel(store.getState())).toBe(false)
    expect(isWorkspacesRailItemActive(store.getState())).toBe(true)
    expect(store.getState().sidebarOpen).toBe(true)
    expect(store.getState().activeGroupIdByWorktree[worktreeId]).toBe(file.groupId)

    // Explicit collapse helper also restores center focus.
    activateChatRailItem(store)
    collapseDockedChatSidebar(store)
    expect(store.getState().sidebarOpen).toBe(false)
    expect(store.getState().activeGroupIdByWorktree[worktreeId]).toBe(file.groupId)
  })

  it('never docks chats belonging to the floating scratch workspace', () => {
    const { store } = createRailWorkspaceStore(FLOATING_TERMINAL_WORKTREE_ID)
    store.getState().createUnifiedTab(FLOATING_TERMINAL_WORKTREE_ID, 'agent-session', {
      id: 'scratch-chat',
      entityId: 'scratch-session',
      agentSessionAgent: 'codex'
    })
    store.getState().createUnifiedTab(FLOATING_TERMINAL_WORKTREE_ID, 'editor', {
      id: 'scratch-file'
    })
    expect(selectDockedChatGroupId(store.getState(), FLOATING_TERMINAL_WORKTREE_ID)).toBeNull()
  })
})
