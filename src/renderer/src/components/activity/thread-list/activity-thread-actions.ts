import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { revealFloatingWorkspacePanel } from '@/components/floating-terminal/workspace/floating-workspace-panel-reveal'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { jumpToWorktreeFromSidebar } from '@/lib/workspace/activation/worktree-jump-navigation'
import { useAppStore } from '@/store/index'
import { openNativeChatSubagent } from '@/components/native-chat/subagents/native-chat-open-subagent'
import { viewClaudeAgentFromRow } from '@/lib/agent-session/navigation/claude-agent-row-view'
import { reopenRetainedProjectSession } from '@/components/sidebar/project-sessions/reopen-retained-project-session'
import { openDesktopStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { cancelPendingBotThreadOpen } from '@/lib/agent-session/open/bot-thread-open-lifecycle'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { AgentChildRowModel } from '../../../../../shared/agent-status/presentation/agent-child-row-model'
import { agentChildRunStateFor } from '../../../../../shared/agent-status/child-work/agent-status-child-work-display'
import { chatPaneKeySessionId } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import {
  getSettingsFocusedExecutionHostId,
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import type { AppState } from '@/store/types'
import type { AgentPaneThread } from '../threads/activity-thread-types'

// Use the scope filter’s focused-host fallback; local would misroute hostless runtime-owned workspaces.
export function getActivityThreadExecutionHostId(
  thread: AgentPaneThread,
  defaultHostId: ExecutionHostId
): ExecutionHostId {
  return getWorktreeExecutionHostId(thread.worktree, thread.repo ?? undefined, defaultHostId)
}

type ActivityThreadWorkspaceCatalog = Pick<
  AppState,
  'worktreesByRepo' | 'detectedWorktreesByRepo' | 'folderWorkspaces' | 'floatingWorkspacePath'
> & { defaultHostId: ExecutionHostId }

function readActivityThreadWorkspaceCatalog(): ActivityThreadWorkspaceCatalog {
  const state = useAppStore.getState()
  return { ...state, defaultHostId: getSettingsFocusedExecutionHostId(state.settings) }
}

export function hasActivityThreadWorkspace(
  thread: AgentPaneThread,
  catalog: ActivityThreadWorkspaceCatalog = readActivityThreadWorkspaceCatalog()
): boolean {
  return Boolean(
    findKnownWorktreeById(
      catalog,
      thread.worktree.id,
      getActivityThreadExecutionHostId(thread, catalog.defaultHostId)
    )
  )
}

function activateThreadTarget(thread: AgentPaneThread): void {
  if (thread.savedProjectChat) {
    const { sessionId, hostId } = thread.savedProjectChat
    const target = structuredAgentSessionTargetForHost(hostId)
    if (target) {
      void openDesktopStructuredSession(
        {
          kind: 'history',
          structuredSession: { sessionId, workspaceId: thread.worktree.id },
          agent: thread.agentType
        },
        { target }
      )
    }
    return
  }
  if (thread.isRetainedClosedSession) {
    void reopenRetainedProjectSession(thread.paneKey)
    return
  }
  const isFloatingTerminal = thread.worktree.id === FLOATING_TERMINAL_WORKTREE_ID
  const executionHostId = getActivityThreadExecutionHostId(
    thread,
    getSettingsFocusedExecutionHostId(useAppStore.getState().settings)
  )
  const chatSessionId = chatPaneKeySessionId(thread.paneKey)
  // Activate before probing residency: cold SSH tabs are revived/seeded here; probing first made remote row clicks no-ops (#16731).
  if (
    !isFloatingTerminal &&
    activateAndRevealWorkspace(thread.worktree.id, {
      executionHostId,
      revealInSidebar: false,
      clearSidebarFilters: false,
      // A chat row's surface is its chat: a terminal seeded into an empty workspace would supersede its open.
      ...(chatSessionId ? { providesInitialSurface: true } : {})
    }) === false
  ) {
    return
  }
  if (
    activateStructuredAgentSessionTab({
      worktreeId: thread.worktree.id,
      tabId: thread.tab.id,
      flashPane: true
    })
  ) {
    openNativeChatSubagent(thread.paneKey, null)
    if (isFloatingTerminal) {
      revealFloatingWorkspacePanel(useAppStore.getState())
    }
    return
  }
  // Read post-activation: the tab this thread points at may have only just been revived.
  const activated = useAppStore.getState()
  const liveTabs = activated.tabsByWorktree[thread.worktree.id] ?? []
  if (!liveTabs.some((tab) => tab.id === thread.tab.id)) {
    // A chat with no tab here (a bot's background run, a closed chat) opens as its history row does.
    if (chatSessionId && !isFloatingTerminal) {
      const target = structuredAgentSessionTargetForHost(executionHostId)
      if (target) {
        void openDesktopStructuredSession(
          {
            kind: 'history',
            structuredSession: { workspaceId: thread.worktree.id, sessionId: chatSessionId },
            agent: thread.agentType
          },
          { target }
        )
      }
    }
    // Retained threads may outlive their tab; keep the workspace activated without focusing an unrelated sibling.
    return
  }
  // Floating tabs have no catalog workspace; reveal their panel without changing the main workspace.
  if (isFloatingTerminal) {
    revealFloatingWorkspacePanel(activated)
  }
  activated.setActiveTabType('terminal', thread.worktree.id)
  const parsed = parsePaneKey(thread.paneKey)
  activateTabAndFocusPane(
    thread.tab.id,
    parsed && parsed.tabId === thread.tab.id ? parsed.leafId : null,
    { flashFocusedPane: true, scrollToBottomIfOutputSinceLastView: true }
  )
}

export function openInlineSubagent(parentThread: AgentPaneThread, model: AgentChildRowModel): void {
  const subagentId = model.providerId ?? model.id
  if (parentThread.isRetainedClosedSession) {
    void reopenRetainedProjectSession(parentThread.paneKey, { subagentId })
    return
  }
  activateThreadTarget(parentThread)
  const parentEntry = parentThread.currentAgentEntry ?? parentThread.paneEntry
  if (chatPaneKeySessionId(parentThread.paneKey) !== null || parentEntry?.structuredHostOwned) {
    openNativeChatSubagent(parentThread.paneKey, subagentId)
    return
  }
  if (parentThread.agentType === 'claude' && parentEntry) {
    const runState = agentChildRunStateFor(model.displayState)
    void viewClaudeAgentFromRow({
      paneKey: `${parentThread.paneKey}\u0000subagent:${model.id}`,
      entry: parentEntry,
      tab: parentThread.tab,
      agentType: model.agentType ?? 'unknown',
      rowSource: 'subagent',
      state: runState === 'monitoring' ? 'working' : runState,
      activationPaneKey: parentThread.paneKey,
      startedAt: model.firstObservedAt > 0 ? model.firstObservedAt : parentEntry.stateStartedAt,
      childRow: model
    })
  }
}

export function createActivityThreadActions({
  getMarkAllReadThreads,
  acknowledgeAgents,
  unacknowledgeAgents,
  setSelectedPaneKey
}: {
  /** Read current badge-coherent threads through a stable handler; Mark all read ignores search/scope so the badge reaches zero. */
  getMarkAllReadThreads: () => AgentPaneThread[]
  acknowledgeAgents: (paneKeys: string[], reads?: undefined, intent?: 'explicit') => void
  unacknowledgeAgents: (paneKeys: string[]) => void
  setSelectedPaneKey?: (paneKey: string | null) => void
}): {
  markThreadRead: (thread: AgentPaneThread) => void
  markThreadUnread: (thread: AgentPaneThread) => void
  markThreadsRead: (threads: readonly AgentPaneThread[]) => void
  markThreadsUnread: (threads: readonly AgentPaneThread[]) => void
  selectThread: (thread: AgentPaneThread) => void
  jumpToWorkspace: (thread: AgentPaneThread) => void
  markAllThreadsRead: () => void
} {
  const markThreadsRead = (threads: readonly AgentPaneThread[]): void => {
    acknowledgeAgents(
      threads
        .filter((thread) => !thread.isUnreportedSession && !thread.isRetainedClosedSession)
        .map((thread) => thread.paneKey),
      undefined,
      'explicit'
    )
  }

  const markThreadsUnread = (threads: readonly AgentPaneThread[]): void => {
    unacknowledgeAgents(
      threads
        .filter((thread) => !thread.isUnreportedSession && !thread.isRetainedClosedSession)
        .map((thread) => thread.paneKey)
    )
  }

  const markThreadRead = (thread: AgentPaneThread): void => markThreadsRead([thread])

  const markThreadUnread = (thread: AgentPaneThread): void => markThreadsUnread([thread])

  const selectThread = (thread: AgentPaneThread): void => {
    // A bot thread link still opening must not take focus from the row the user just picked.
    cancelPendingBotThreadOpen()
    setSelectedPaneKey?.(thread.paneKey)
    activateThreadTarget(thread)
  }

  const jumpToWorkspace = (thread: AgentPaneThread): void => {
    const catalog = readActivityThreadWorkspaceCatalog()
    if (!hasActivityThreadWorkspace(thread, catalog)) {
      return
    }
    markThreadRead(thread)
    jumpToWorktreeFromSidebar(thread.worktree.id, {
      executionHostId: getActivityThreadExecutionHostId(thread, catalog.defaultHostId)
    })
  }

  const markAllThreadsRead = (): void => {
    const unreadKeys = getMarkAllReadThreads()
      .filter((t) => t.unread)
      .map((t) => t.paneKey)
    if (unreadKeys.length === 0) {
      return
    }
    acknowledgeAgents(unreadKeys, undefined, 'explicit')
  }

  return {
    markThreadRead,
    markThreadUnread,
    markThreadsRead,
    markThreadsUnread,
    selectThread,
    jumpToWorkspace,
    markAllThreadsRead
  }
}
