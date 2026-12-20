import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { parseAgentStatusPaneIdentity } from '../../../../../shared/agent-status/identity/agent-status-worktree-attribution'
import {
  chatPaneKey,
  structuredAgentSessionTabId
} from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TabBarItem } from './tab-bar-item-model'

/** True when an orchestration context belongs to a child/subagent worker rather than a top-level tab. */
export function isSubagentOrchestrationContext(
  paneKey: string,
  context: AgentStatusOrchestrationContext | undefined
): boolean {
  if (!context) {
    return false
  }
  if (context.parentPaneKey && context.parentPaneKey !== paneKey) {
    return true
  }
  return Boolean(context.parentTerminalHandle || context.coordinatorHandle)
}

export function collectSubagentTabMatchers(
  orchestrationByPaneKey: Readonly<Record<string, AgentStatusOrchestrationContext>>
): { paneKeys: Set<string>; tabIds: Set<string> } {
  const paneKeys = new Set<string>()
  const tabIds = new Set<string>()
  for (const [paneKey, context] of Object.entries(orchestrationByPaneKey)) {
    if (!isSubagentOrchestrationContext(paneKey, context)) {
      continue
    }
    paneKeys.add(paneKey)
    const parsed = parseAgentStatusPaneIdentity(paneKey)
    if (parsed) {
      tabIds.add(parsed.tabId)
    }
  }
  return { paneKeys, tabIds }
}

export function isHiddenSubagentTab(
  tab: Pick<Tab, 'contentType' | 'entityId' | 'id' | 'isPinned'>,
  orchestrationByPaneKey: Readonly<Record<string, AgentStatusOrchestrationContext>>
): boolean {
  if (tab.isPinned) {
    return false
  }
  const { paneKeys, tabIds } = collectSubagentTabMatchers(orchestrationByPaneKey)
  if (tab.contentType === 'agent-session') {
    return (
      paneKeys.has(chatPaneKey(tab.entityId)) ||
      tabIds.has(tab.id) ||
      tabIds.has(structuredAgentSessionTabId(tab.entityId))
    )
  }
  if (tab.contentType === 'terminal') {
    return tabIds.has(tab.entityId)
  }
  return false
}

/** Filters orchestration subagent tabs out of the top tab strip while preserving array identity when none match. */
export function filterSubagentTabBarItems(
  items: TabBarItem[],
  orchestrationByPaneKey: Readonly<Record<string, AgentStatusOrchestrationContext>>
): TabBarItem[] {
  const { paneKeys, tabIds } = collectSubagentTabMatchers(orchestrationByPaneKey)
  if (paneKeys.size === 0 && tabIds.size === 0) {
    return items
  }
  const filtered = items.filter((item) => {
    if (item.isPinned) {
      return true
    }
    if (item.type === 'agent-session') {
      return (
        !paneKeys.has(chatPaneKey(item.data.entityId)) &&
        !tabIds.has(item.id) &&
        !tabIds.has(structuredAgentSessionTabId(item.data.entityId))
      )
    }
    if (item.type === 'terminal') {
      return !tabIds.has(item.id)
    }
    return true
  })
  return filtered.length === items.length ? items : filtered
}
