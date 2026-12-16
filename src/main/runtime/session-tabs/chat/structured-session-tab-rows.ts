import type { StructuredAgentSessionTab } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host-tabs'
import { defaultAgentChatLabel } from '../../../../shared/agent-session/conversation-naming/agent-session-chat-label'
import { isReopenedChatTabId } from '../../../../shared/agent-session/view/structured-agent-session-host-tab-id'
import type { RuntimeMobileSessionAgentTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { withMainTabOrder } from '../layout/main-session-tab-order'
import type { MainSessionTabRows } from '../layout/main-session-tab-rows'
import { normalizeMobileSessionTabSelection } from '../layout/mobile-session-tab-selection'
import { mobileChatTabId } from './agent-session-tab-identity'
import type { MioRuntimeService } from '../../mio-runtime'

export function structuredSessionTabRow(
  id: string,
  session: StructuredAgentSessionTab,
  isActive: boolean
): RuntimeMobileSessionAgentTab {
  return {
    type: 'agent-session',
    id,
    title: defaultAgentChatLabel(session.agent),
    sessionId: session.sessionId,
    agent: session.agent,
    isActive
  }
}

function singleChatGroup(snapshot: MainSessionTabRows) {
  const group = snapshot.tabGroups?.[0]
  if (
    !group ||
    snapshot.tabGroups?.length !== 1 ||
    group.id !== snapshot.activeGroupId ||
    (group.activeTabId && isReopenedChatTabId(group.activeTabId)) ||
    group.recentTabIds?.some(isReopenedChatTabId) ||
    group.tabOrder.some(isReopenedChatTabId)
  ) {
    return undefined
  }
  return group
}

function appendRestoredChatTabs(
  existing: RuntimeMobileSessionTabsSnapshot,
  sessions: readonly StructuredAgentSessionTab[],
  savedOrder: MainSessionTabRows | undefined
): RuntimeMobileSessionTabsSnapshot | undefined {
  const group = singleChatGroup(existing)
  const order = savedOrder ? singleChatGroup(savedOrder) : group
  if (
    !group ||
    !order ||
    group.id !== order.id ||
    !existing.tabs.length ||
    !Number.isSafeInteger(existing.snapshotVersion + sessions.length)
  ) {
    return undefined
  }
  const listed = new Set(order.tabOrder)
  const ids = new Set<string>()
  for (const tab of existing.tabs) {
    if (
      tab.type !== 'agent-session' ||
      !listed.has(tab.id) ||
      tab.id !== mobileChatTabId(tab.sessionId) ||
      ids.has(tab.id)
    ) {
      return undefined
    }
    ids.add(tab.id)
  }
  if (listed.size !== order.tabOrder.length || (!savedOrder && ids.size !== listed.size)) {
    return undefined
  }
  const added: RuntimeMobileSessionAgentTab[] = []
  for (const session of sessions) {
    const id = mobileChatTabId(session.sessionId)
    if (isReopenedChatTabId(id) || (savedOrder && !listed.has(id))) {
      return undefined
    }
    if (!ids.has(id)) {
      ids.add(id)
      added.push(structuredSessionTabRow(id, session, false))
    }
  }
  if (!added.length) {
    return existing
  }
  const snapshot: RuntimeMobileSessionTabsSnapshot = {
    worktree: existing.worktree,
    publicationEpoch: existing.publicationEpoch,
    snapshotVersion: existing.snapshotVersion + added.length,
    activeGroupId: existing.activeGroupId,
    activeTabId: existing.activeTabId,
    activeTabType: existing.activeTabType,
    tabGroups: savedOrder
      ? [group]
      : [{ ...group, tabOrder: [...group.tabOrder, ...added.map((tab) => tab.id)] }],
    ...(existing.tabGroupLayout ? { tabGroupLayout: existing.tabGroupLayout } : {}),
    tabs: [...existing.tabs.map((tab) => ({ ...tab })), ...added]
  }
  return savedOrder
    ? withMainTabOrder(snapshot, savedOrder)
    : normalizeMobileSessionTabSelection(snapshot)
}

export function projectRestoredChatTabs(
  runtime: Pick<
    MioRuntimeService,
    | 'projectStructuredAgentSessionTab'
    | 'mobileSessionTabsByWorktree'
    | 'storeMobileSessionSnapshot'
  >,
  sessions: readonly StructuredAgentSessionTab[],
  readOrder: (workspaceId: string) => MainSessionTabRows | undefined,
  canBatch: (workspaceId: string) => boolean
): void {
  const savedOrders = new Map<string, MainSessionTabRows | undefined>()
  let index = 0
  while (index < sessions.length) {
    const first = sessions[index++]!
    const { workspaceId } = first
    if (!savedOrders.has(workspaceId)) {
      savedOrders.set(workspaceId, readOrder(workspaceId))
    }
    const savedOrder = savedOrders.get(workspaceId)
    const publish = (session: StructuredAgentSessionTab) =>
      runtime.projectStructuredAgentSessionTab({
        ...session,
        activate: false,
        notify: false,
        savedOrder
      })
    publish(first)
    let end = index
    while (end < sessions.length && sessions[end]!.workspaceId === workspaceId) {
      end++
    }
    const existing = runtime.mobileSessionTabsByWorktree.get(workspaceId)
    const next =
      end - index > 1 && existing?.worktree === workspaceId && canBatch(workspaceId)
        ? appendRestoredChatTabs(existing, sessions.slice(index, end), savedOrder)
        : undefined
    if (next) {
      if (next !== existing) {
        runtime.storeMobileSessionSnapshot(workspaceId, next)
      }
      index = end
    } else {
      while (index < end) {
        publish(sessions[index++]!)
      }
    }
  }
}
