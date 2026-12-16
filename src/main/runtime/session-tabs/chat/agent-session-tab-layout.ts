// Persist windowless chat tabs too, so the host layout remains complete.

import type { AgentType } from '../../../../shared/agent-status/contracts/agent-status-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { applyLayoutCommand } from '../../../../shared/workspace-layout/workspace-layout-commands'
import { loadWorkspaceLayoutWithoutReport } from '../../../../shared/workspace-layout/persistence/workspace-layout-load'
import { nameBasedLoadContext } from '../../../../shared/workspace-layout/persistence/workspace-layout-minted-ids'
import type { CommandOf } from '../../../../shared/workspace-layout/workspace-layout-command-types'
import type { WorkspaceLayout } from '../../../../shared/workspace-layout/workspace-layout-model'
import { saveWorkspaceLayout } from '../../../../shared/workspace-layout/persistence/workspace-layout-save'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import { randomUUID } from 'node:crypto'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { structuredAgentSessionTabId } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import { isReopenedChatTabId } from '../../../../shared/agent-session/view/structured-agent-session-host-tab-id'
import { resolveChatTabActivation } from './agent-session-tab-identity'
import { savedChatTabFinder } from './structured-conversation-tab-namer'

/** Placement in the creating client's host-owned group/tab ids. */
export type ChatTabPlacement = { groupId?: string; afterTabId?: string }

/** Saved layouts and window-owned publications resolve the same captured source placement. */
export function resolveChatTabPlacement(
  groups: readonly { id: string; tabOrder: readonly string[] }[],
  activeGroupId: string | undefined,
  placement?: ChatTabPlacement,
  chats: readonly { id: string; sessionId: string; type: 'agent-session' }[] = []
): ChatTabPlacement {
  const holds = (id: string | undefined) => groups.some((group) => group.id === id)
  // A client without group ids (a phone) names only the tab to follow, so its group is the place.
  const captured = placement?.afterTabId
  let after = captured
  if (
    captured &&
    !groups.some((group) => group.tabOrder.includes(captured)) &&
    !isReopenedChatTabId(captured)
  ) {
    const listed = new Set(groups.flatMap((group) => group.tabOrder))
    const ordinary = chats.filter((tab) => !isReopenedChatTabId(tab.id) && listed.has(tab.id))
    const rowAnchor = resolveChatTabActivation(ordinary, captured)
    after = ordinary.find(
      (tab) =>
        tab.id === rowAnchor ||
        [structuredAgentSessionTabId(tab.sessionId), chatTabId(tab.sessionId)].includes(captured)
    )?.id
  }
  const anchorGroupId = after
    ? groups.find((group) => group.tabOrder.includes(after))?.id
    : undefined
  // Prefer an existing client group, then the anchor's, then the active group; otherwise open creates one.
  const groupId = holds(placement?.groupId)
    ? placement?.groupId
    : (anchorGroupId ?? (holds(activeGroupId) ? activeGroupId : undefined))
  const afterTabId =
    after && groups.some((group) => group.id === groupId && group.tabOrder.includes(after))
      ? after
      : undefined
  return { groupId, afterTabId }
}

export type ChatTabChange =
  | { open: { sessionId: string; agent: AgentType; tabId: string; placement?: ChatTabPlacement } }
  | { close: string; tabId?: string }

export type ChatTabLayoutCommand =
  | (CommandOf<'openAgentSessionTab'> & { tabId: string })
  | (CommandOf<'closeTabs'> & { tabIds: [string] })

/** Shared by main's queue and windowless saves; null means unchanged. */
export function chatTabLayoutCommand(
  workspace: WorkspaceLayout | undefined,
  activeGroupId: string | undefined,
  worktreeId: string,
  change: ChatTabChange,
  tabIdsBySession?: ReadonlyMap<string, string>
): ChatTabLayoutCommand | null {
  const placement = 'open' in change ? change.open.placement : undefined
  const { groupId, afterTabId } = resolveChatTabPlacement(
    workspace?.groups ?? [],
    activeGroupId,
    placement,
    placement?.afterTabId
      ? workspace?.tabs.flatMap((tab) =>
          tab.kind === 'agent-session'
            ? [{ id: tab.id, sessionId: tab.entityId, type: 'agent-session' as const }]
            : []
        )
      : undefined
  )
  const sessionId = 'close' in change ? change.close : change.open.sessionId
  const tabId = tabIdsBySession
    ? tabIdsBySession.get(sessionId)
    : workspace?.tabs.find((tab) => tab.kind === 'agent-session' && tab.entityId === sessionId)?.id
  if ('close' in change) {
    return tabId && change.tabId === tabId
      ? { type: 'closeTabs', workspace: worktreeId, tabIds: [tabId], force: true }
      : null
  }
  if (tabId) {
    return (isReopenedChatTabId(change.open.tabId) || isReopenedChatTabId(tabId)) &&
      tabId !== change.open.tabId
      ? { type: 'closeTabs', workspace: worktreeId, tabIds: [tabId], force: true }
      : null
  }
  const { sessionId: openedSessionId, agent, tabId: openedTabId } = change.open
  return {
    type: 'openAgentSessionTab',
    workspace: worktreeId,
    sessionId: openedSessionId,
    agent,
    tabId: openedTabId,
    ...(groupId ? { groupId } : {}),
    ...(afterTabId ? { afterTabId } : {})
  }
}

export function loadChatTabLayout(
  hostId: ExecutionHostId,
  session: WorkspaceSessionState,
  worktreeId: string
) {
  const loaded = loadWorkspaceLayoutWithoutReport(hostId, session, nameBasedLoadContext())
  return { loaded, activeGroupId: loaded.desktopView.activeGroupIdByWorktree?.[worktreeId] }
}

function alreadyOpenChatTabs(
  session: WorkspaceSessionState,
  worktreeId: string,
  changes: readonly ChatTabChange[]
): boolean {
  const tabs = session.unifiedTabs?.[worktreeId]
  if (!tabs?.length || changes.some((change) => 'close' in change || change.open.placement)) {
    return false
  }
  if (session.tabsByWorktree?.[worktreeId]?.length && session.terminalSurfaceTombstonesByPaneKey) {
    return false
  }
  const ids = new Set<string>()
  for (const tab of tabs) {
    if (ids.has(tab.id)) {
      return false
    }
    ids.add(tab.id)
  }
  const saved = savedChatTabFinder(() => tabs)
  return changes.every(
    (change) =>
      'open' in change &&
      !!change.open.tabId &&
      saved(change.open.sessionId)?.id === change.open.tabId
  )
}

export function withChatTabChanges(
  hostId: ExecutionHostId,
  session: WorkspaceSessionState,
  worktreeId: string,
  changes: readonly ChatTabChange[]
): WorkspaceSessionState | null {
  if (!changes.length || alreadyOpenChatTabs(session, worktreeId, changes)) {
    return null
  }
  const { loaded, activeGroupId } = loadChatTabLayout(hostId, session, worktreeId)
  let layout = loaded.layout
  let previousTabs: WorkspaceLayout['tabs'] | undefined
  let tabIdsBySession: Map<string, string> | undefined
  for (const change of changes) {
    for (let step = 0; step < 2; step++) {
      const workspace = layout.workspaces[worktreeId]
      if (workspace?.tabs !== previousTabs) {
        previousTabs = workspace?.tabs
        tabIdsBySession = undefined
      } else if (previousTabs && !tabIdsBySession) {
        tabIdsBySession = new Map()
        for (const tab of previousTabs) {
          if (tab.kind === 'agent-session' && !tabIdsBySession.has(tab.entityId)) {
            tabIdsBySession.set(tab.entityId, tab.id)
          }
        }
      }
      const command = chatTabLayoutCommand(
        workspace,
        activeGroupId,
        worktreeId,
        change,
        tabIdsBySession
      )
      const applied = command
        ? applyLayoutCommand(layout, command, {
            mintId: randomUUID,
            mintLeafId: randomUUID,
            now: Date.now
          })
        : null
      if (applied?.ok) {
        layout = applied.model
      }
      if (!applied?.ok || !('open' in change) || command?.type !== 'closeTabs') {
        break
      }
    }
  }
  return layout === loaded.layout ? null : saveWorkspaceLayout({ ...loaded, layout })
}

export function chatTabId(sessionId: string): string {
  return (
    getStructuredAgentSessionHost()?.getSessionTabId?.(sessionId) ??
    structuredAgentSessionTabId(sessionId)
  )
}
