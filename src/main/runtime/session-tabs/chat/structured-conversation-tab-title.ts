import { defaultAgentChatLabel } from '../../../../shared/agent-session/conversation-naming/agent-session-chat-label'
import type { RuntimeMobileSessionAgentTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { readAgentOrchestrationProjectionRecords } from '../../orchestration/addressing/orchestration-fleet-agent-status-snapshot'
import { readSubagentSessionIds } from '../../orchestration/crew/session-worker-parent-lineage'

/** Whether a chat is a fork on this host, so phones draw its fork mark. */
export type StructuredConversationForked = (sessionId: string) => boolean

export function structuredConversationForked(sessionId: string): boolean {
  return !!getStructuredAgentSessionHost()?.deps?.store?.getConversation(sessionId)?.forkedFrom
}

function titledTab(
  tab: RuntimeMobileSessionAgentTab,
  name: string | null | undefined,
  forked: StructuredConversationForked
): RuntimeMobileSessionAgentTab {
  const title = name ?? defaultAgentChatLabel(tab.agent)
  const isFork = forked(tab.sessionId)
  if (tab.title === title && (tab.forked === true) === isFork) {
    return tab
  }
  const { forked: _forked, ...rest } = tab
  return { ...rest, title, ...(isFork ? { forked: true as const } : {}) }
}

/** Project the one durable conversation name onto each structured tab's display title. */
export function titleStructuredConversationTabs(
  snapshot: RuntimeMobileSessionTabsSnapshot,
  nameFor: (sessionId: string) => string | null | undefined,
  forked: StructuredConversationForked,
  orchestrationDb?: OrchestrationDb | null
): RuntimeMobileSessionTabsSnapshot {
  let changed = false
  const tabs = snapshot.tabs.map((tab) => {
    if (tab.type !== 'agent-session') {
      return tab
    }
    const next = titledTab(tab, nameFor(tab.sessionId), forked)
    changed ||= next !== tab
    return next
  })
  const titled = changed ? { ...snapshot, tabs } : snapshot
  return orchestrationDb === undefined
    ? titled
    : markStructuredSubagentTabs(titled, orchestrationDb)
}

/** Apply a saved-session title change with one snapshot fence per workspace. */
export function retitleStructuredConversationTabs(
  snapshot: RuntimeMobileSessionTabsSnapshot,
  names: ReadonlyMap<string, string | null>,
  forked: StructuredConversationForked
): RuntimeMobileSessionTabsSnapshot | null {
  let changed = false
  const tabs = snapshot.tabs.map((tab) => {
    if (tab.type !== 'agent-session' || !names.has(tab.sessionId)) {
      return tab
    }
    const next = titledTab(tab, names.get(tab.sessionId), forked)
    changed ||= next !== tab
    return next
  })
  return changed ? { ...snapshot, tabs, snapshotVersion: snapshot.snapshotVersion + 1 } : null
}

/** Stamp `isSubagent: true` on structured tabs backed by orchestration workers/subagents. */
export function markStructuredSubagentTabs(
  snapshot: RuntimeMobileSessionTabsSnapshot,
  db: OrchestrationDb | null
): RuntimeMobileSessionTabsSnapshot {
  const agentSessionIds = snapshot.tabs
    .filter((tab) => tab.type === 'agent-session')
    .map((tab) => tab.sessionId)
  if (agentSessionIds.length === 0) {
    return snapshot
  }
  const subagentSessionIds = readSubagentSessionIds(
    db,
    readAgentOrchestrationProjectionRecords(),
    agentSessionIds
  )
  let changed = false
  const tabs = snapshot.tabs.map((tab) => {
    if (tab.type !== 'agent-session') {
      return tab
    }
    const isSubagent = subagentSessionIds.has(tab.sessionId)
    if ((tab.isSubagent === true) === isSubagent) {
      return tab
    }
    changed = true
    if (isSubagent) {
      return { ...tab, isSubagent: true as const }
    }
    const { isSubagent: _removed, ...rest } = tab
    return rest
  })
  return changed ? { ...snapshot, tabs } : snapshot
}
