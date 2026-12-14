import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { parseAgentStatusPaneIdentity } from '../../../../../shared/agent-status/identity/agent-status-worktree-attribution'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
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
): { paneKeys: Set<string>; terminalTabIds: Set<string> } {
  const paneKeys = new Set<string>()
  const terminalTabIds = new Set<string>()
  for (const [paneKey, context] of Object.entries(orchestrationByPaneKey)) {
    if (!isSubagentOrchestrationContext(paneKey, context)) {
      continue
    }
    paneKeys.add(paneKey)
    const parsed = parseAgentStatusPaneIdentity(paneKey)
    if (parsed) {
      terminalTabIds.add(parsed.tabId)
    }
  }
  return { paneKeys, terminalTabIds }
}

export function isHiddenSubagentTab(
  tab: Pick<Tab, 'contentType' | 'entityId' | 'id' | 'isPinned'>,
  orchestrationByPaneKey: Readonly<Record<string, AgentStatusOrchestrationContext>>
): boolean {
  if (tab.isPinned) {
    return false
  }
  if (tab.contentType === 'agent-session') {
    const paneKey = chatPaneKey(tab.entityId)
    return isSubagentOrchestrationContext(paneKey, orchestrationByPaneKey[paneKey])
  }
  if (tab.contentType === 'terminal') {
    for (const [paneKey, context] of Object.entries(orchestrationByPaneKey)) {
      if (
        isSubagentOrchestrationContext(paneKey, context) &&
        parseAgentStatusPaneIdentity(paneKey)?.tabId === tab.entityId
      ) {
        return true
      }
    }
  }
  return false
}

/** Filters orchestration subagent tabs out of the top tab strip while preserving array identity when none match. */
export function filterSubagentTabBarItems(
  items: TabBarItem[],
  orchestrationByPaneKey: Readonly<Record<string, AgentStatusOrchestrationContext>>
): TabBarItem[] {
  const { paneKeys, terminalTabIds } = collectSubagentTabMatchers(orchestrationByPaneKey)
  if (paneKeys.size === 0 && terminalTabIds.size === 0) {
    return items
  }
  const filtered = items.filter((item) => {
    if (item.isPinned) {
      return true
    }
    if (item.type === 'agent-session') {
      return !paneKeys.has(chatPaneKey(item.data.entityId))
    }
    if (item.type === 'terminal') {
      return !terminalTabIds.has(item.id)
    }
    return true
  })
  return filtered.length === items.length ? items : filtered
}
