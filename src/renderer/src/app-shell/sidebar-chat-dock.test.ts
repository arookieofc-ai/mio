import { describe, expect, it, vi } from 'vitest'
import { createTabsSliceMockApi } from '@/store/slices/tabs/tabs-slice-test-harness'
import { createTestStore, seedStore } from '@/store/testing/app-store-test-fixture'
import { getDefaultSettings } from '../../../shared/mio-profiles/constants'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../shared/workspace/identity/floating-workspace-id'
import {
  activateChatRailItem,
  activateWorkspacesRailItem,
  collapseDockedChatSidebar,
  isWorkspacesRailItemActive,
  toggleTerminalChatSidebarDock
} from '@/components/app-rail/app-rail-navigation'
import { buildPersistedUnifiedTabSessionData } from '@/lib/workspace/persistence/workspace-session-unified-tabs'
import { parseWorkspaceSession } from '../../../shared/workspace-session/workspace-session-schema'
import { buildHydratedTabState } from '@/store/slices/tabs/tabs-hydration'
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
  it('keeps chat docked in the AI sidebar even when no editor files are open, and stays docked after closing the last file', () => {
    const { store, worktreeId } = createRailWorkspaceStore()
    const chat = store.getState().createUnifiedTab(worktreeId, 'agent-session', {
      id: 'chat-1',
      entityId: 'session-1',
      agentSessionAgent: 'codex'
    })

    const dockedEmptyCenter = selectWorkspaceChatDock(store.getState(), worktreeId)
    expect(dockedEmptyCenter).toMatchObject({
      chatGroupId: chat.groupId,
      hasNonChatGroup: false,
      isDocked: true,
      canShowChatInSidebar: true
    })
    expect(selectDockedChatGroupId(store.getState(), worktreeId)).toBe(chat.groupId)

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

    // Closing the last file keeps chat docked in the right AI sidebar while the center shows the empty editor stage.
    store.getState().closeUnifiedTab(file.id)
    expect(selectWorkspaceChatDock(store.getState(), worktreeId)).toMatchObject({
      chatGroupId: chat.groupId,
      hasNonChatGroup: false,
      isDocked: true,
      canShowChatInSidebar: true
    })
    expect(hasVisibleLayoutGroup(store.getState().layoutByWorktree[worktreeId], chat.groupId)).toBe(
      false
    )
  })

  it('keeps left engineering tools and workspace visibility independent when the chat tool moves or closes and restores center focus', () => {
    const { store, worktreeId } = createRailWorkspaceStore()
    const chat = store.getState().createUnifiedTab(worktreeId, 'agent-session', {
      id: 'chat-1',
      entityId: 'session-1',
      agentSessionAgent: 'codex'
    })
    const file = store.getState().createUnifiedTab(worktreeId, 'editor', { id: 'file-1' })

    // Left Explorer stays open by default while opening AI Agents expands the right AI sidebar.
    activateChatRailItem(store)
    expect(selectChatRailPanel(store.getState())).toBe(true)
    expect(store.getState().sidebarOpen).toBe(true)
    expect(store.getState().activeGroupIdByWorktree[worktreeId]).toBe(chat.groupId)
    expect(isWorkspacesRailItemActive(store.getState())).toBe(false)
    expect(store.getState().rightSidebarOpenBySide).toEqual({ left: true, right: true })

    store.getState().setActivityBarSide('agent-tasks', 'left')
    expect(store.getState().rightSidebarOpenBySide).toEqual({ left: true, right: false })
    activateChatRailItem(store)
    expect(store.getState().sidebarOpen).toBe(true)
    expect(selectChatRailPanel(store.getState())).toBe(false)
    expect(store.getState().activeGroupIdByWorktree[worktreeId]).toBe(file.groupId)

    // Clicking Chat again re-opens the docked Chat panel and restores chat focus.
    activateChatRailItem(store)
    expect(store.getState().sidebarOpen).toBe(true)
    expect(selectChatRailPanel(store.getState())).toBe(true)
    expect(store.getState().activeGroupIdByWorktree[worktreeId]).toBe(chat.groupId)

    // The workspace list takes the left slot back, leaving right-side tools alone.
    store.getState().setRightSidebarSideTab('right', 'explorer')
    activateWorkspacesRailItem(store)
    expect(selectChatRailPanel(store.getState())).toBe(false)
    expect(isWorkspacesRailItemActive(store.getState())).toBe(true)
    expect(store.getState().rightSidebarOpenBySide).toEqual({ left: false, right: true })
    store.getState().setSidebarOpen(false)
    activateChatRailItem(store)
    collapseDockedChatSidebar(store)
    expect(selectChatRailPanel(store.getState())).toBe(false)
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

  it('docks and undocks CLI terminals in the Chat sidebar and round-trips through persistence', () => {
    const { store, worktreeId } = createRailWorkspaceStore()
    const file = store.getState().createUnifiedTab(worktreeId, 'editor', { id: 'file-1' })
    const cli = store.getState().createTab(worktreeId, file.groupId, undefined, {
      launchAgent: 'codex'
    })

    // Docking a terminal beside an open file creates the Chat panel and reveals the Chat sidebar.
    expect(toggleTerminalChatSidebarDock(store, cli.id, true)).toBe(true)
    const docked = selectWorkspaceChatDock(store.getState(), worktreeId)
    expect(docked.isDocked).toBe(true)
    expect(selectChatRailPanel(store.getState())).toBe(true)
    expect(store.getState().sidebarOpen).toBe(true)
    expect(store.getState().getTab(cli.id)).toMatchObject({
      groupId: docked.chatGroupId,
      chatPanelDocked: true
    })

    // Creating a second terminal explicitly inside the docked Chat panel keeps it docked;
    // creating a default terminal without target stays in the main area.
    const dockedSecond = store.getState().createTab(worktreeId, docked.chatGroupId ?? undefined)
    expect(store.getState().getTab(dockedSecond.id)).toMatchObject({
      groupId: docked.chatGroupId,
      chatPanelDocked: true
    })
    const mainTerminal = store.getState().createTab(worktreeId)
    expect(store.getState().getTab(mainTerminal.id)?.groupId).not.toBe(docked.chatGroupId)
    expect(store.getState().getTab(mainTerminal.id)?.chatPanelDocked).toBeUndefined()

    // Session persistence preserves docked terminals inside the Chat panel.
    const saved = buildPersistedUnifiedTabSessionData(store.getState())
    const parsed = parseWorkspaceSession({
      activeRepoId: null,
      activeWorktreeId: worktreeId,
      activeTabId: null,
      tabsByWorktree: {},
      terminalLayoutsByTabId: {},
      ...saved
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) {
      throw new Error('invalid session')
    }
    const restored = buildHydratedTabState(parsed.value, new Set([worktreeId]))
    const restoredChatGroup = restored.groupsByWorktree[worktreeId].find((g) => g.isChatPanel)
    expect(restoredChatGroup?.tabOrder).toEqual([cli.id, dockedSecond.id])
    expect(
      restored.unifiedTabsByWorktree[worktreeId].find((t) => t.id === cli.id)?.chatPanelDocked
    ).toBe(true)

    // Dragging/moving another terminal into the Chat panel marks it docked; undocking returns it to main.
    expect(store.getState().dropUnifiedTab(mainTerminal.id, { groupId: docked.chatGroupId! })).toBe(
      true
    )
    expect(store.getState().getTab(mainTerminal.id)?.chatPanelDocked).toBe(true)
    expect(toggleTerminalChatSidebarDock(store, cli.id, false)).toBe(true)
    expect(store.getState().getTab(cli.id)?.groupId).toBe(file.groupId)
    expect(store.getState().getTab(cli.id)?.chatPanelDocked).toBeUndefined()
  })
})
