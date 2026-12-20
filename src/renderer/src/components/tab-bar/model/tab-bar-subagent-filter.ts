import type { AppState } from '@/store/types'
import {
  selectVisibleAgentOrchestration,
  type VisibleOrchestrationState
} from '@/runtime/agent-orchestration/visible-agent-orchestration'
import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { parseAgentStatusPaneIdentity } from '../../../../../shared/agent-status/identity/agent-status-worktree-attribution'
import {
  chatPaneKey,
  chatPaneKeySessionId,
  structuredAgentSessionTabId
} from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import {
  isWebTerminalSurfaceTabId,
  toWebTerminalSurfaceTabId
} from '../../../../../shared/workspace-layout/terminal-surface-id'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TabBarItem } from './tab-bar-item-model'

const STRUCTURED_AGENT_SESSION_TAB_PREFIX = structuredAgentSessionTabId('')

export type SubagentTabMatchers = {
  readonly paneKeys: ReadonlySet<string>
  readonly tabIds: ReadonlySet<string>
}

export type SubagentTabFilterInput =
  | SubagentTabMatchers
  | Readonly<Record<string, AgentStatusOrchestrationContext>>

export type SubagentTabFilterState = VisibleOrchestrationState &
  Partial<Pick<AppState, 'agentStatusByPaneKey' | 'remoteAgentOrchestrationByHost'>>

const EMPTY_MATCHERS: SubagentTabMatchers = Object.freeze({
  paneKeys: new Set<string>(),
  tabIds: new Set<string>()
})

function isSubagentTabMatchers(input: SubagentTabFilterInput): input is SubagentTabMatchers {
  return (
    typeof input === 'object' &&
    input !== null &&
    'paneKeys' in input &&
    input.paneKeys instanceof Set &&
    'tabIds' in input &&
    input.tabIds instanceof Set
  )
}

function paneSessionId(paneKey: string): string | null {
  const direct = chatPaneKeySessionId(paneKey)
  if (direct) {
    return direct
  }
  const parsed = parseAgentStatusPaneIdentity(paneKey)
  if (parsed?.tabId.startsWith(STRUCTURED_AGENT_SESSION_TAB_PREFIX)) {
    return parsed.tabId.slice(STRUCTURED_AGENT_SESSION_TAB_PREFIX.length) || null
  }
  return null
}

/** True when an orchestration context belongs to a child/subagent worker rather than a top-level tab. */
export function isSubagentOrchestrationContext(
  paneKey: string,
  context: AgentStatusOrchestrationContext | undefined
): boolean {
  if (!context) {
    return false
  }
  if (context.parentPaneKey && context.parentPaneKey !== paneKey) {
    const selfSession = paneSessionId(paneKey)
    const parentSession = paneSessionId(context.parentPaneKey)
    if (!selfSession || !parentSession || selfSession !== parentSession) {
      return true
    }
  }
  return Boolean(context.parentTerminalHandle || context.coordinatorHandle)
}

function addSubagentPane(
  paneKey: string,
  paneKeys: Set<string>,
  tabIds: Set<string>,
  includeMirroredTerminal = false
): void {
  paneKeys.add(paneKey)
  const parsed = parseAgentStatusPaneIdentity(paneKey)
  if (!parsed) {
    return
  }
  tabIds.add(parsed.tabId)
  if (
    includeMirroredTerminal &&
    !parsed.tabId.startsWith(STRUCTURED_AGENT_SESSION_TAB_PREFIX) &&
    !isWebTerminalSurfaceTabId(parsed.tabId)
  ) {
    tabIds.add(toWebTerminalSurfaceTabId(parsed.tabId))
  }
}

function collectFromOrchestrationRecord(
  orchestrationByPaneKey: Readonly<Record<string, AgentStatusOrchestrationContext>> | undefined,
  paneKeys: Set<string>,
  tabIds: Set<string>,
  includeMirroredTerminal = false
): void {
  if (!orchestrationByPaneKey) {
    return
  }
  for (const [paneKey, context] of Object.entries(orchestrationByPaneKey)) {
    if (!isSubagentOrchestrationContext(paneKey, context)) {
      continue
    }
    addSubagentPane(paneKey, paneKeys, tabIds, includeMirroredTerminal)
  }
}

export function collectSubagentTabMatchers(
  orchestrationByPaneKey: Readonly<Record<string, AgentStatusOrchestrationContext>>
): SubagentTabMatchers {
  const paneKeys = new Set<string>()
  const tabIds = new Set<string>()
  collectFromOrchestrationRecord(orchestrationByPaneKey, paneKeys, tabIds)
  return paneKeys.size === 0 && tabIds.size === 0 ? EMPTY_MATCHERS : { paneKeys, tabIds }
}

function resolveMatchers(input: SubagentTabFilterInput): SubagentTabMatchers {
  return isSubagentTabMatchers(input) ? input : collectSubagentTabMatchers(input)
}

function sameStringSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) {
    return false
  }
  for (const value of a) {
    if (!b.has(value)) {
      return false
    }
  }
  return true
}

let stateMatchersCache: {
  visible: Readonly<Record<string, AgentStatusOrchestrationContext>>
  local: Readonly<Record<string, AgentStatusOrchestrationContext>> | undefined
  remote:
    | Readonly<Record<string, Readonly<Record<string, AgentStatusOrchestrationContext>>>>
    | undefined
  live: AppState['agentStatusByPaneKey'] | undefined
  matchers: SubagentTabMatchers
} | null = null

/** Worktree-independent subagent matchers combining visible, local, raw remote, and live hook orchestration with referential stability across unrelated status ticks. */
export function selectHiddenSubagentTabMatchers(
  state: SubagentTabFilterState
): SubagentTabMatchers {
  const visible = selectVisibleAgentOrchestration(state)
  const local = state.runtimeAgentOrchestrationByPaneKey
  const remote = state.remoteAgentOrchestrationByHost
  const live = state.agentStatusByPaneKey
  if (
    stateMatchersCache &&
    stateMatchersCache.visible === visible &&
    stateMatchersCache.local === local &&
    stateMatchersCache.remote === remote &&
    stateMatchersCache.live === live
  ) {
    return stateMatchersCache.matchers
  }

  const paneKeys = new Set<string>()
  const tabIds = new Set<string>()
  collectFromOrchestrationRecord(visible, paneKeys, tabIds)
  if (local && local !== visible) {
    collectFromOrchestrationRecord(local, paneKeys, tabIds)
  }
  if (remote) {
    // Raw remote contexts retain parent links even when remoteRowContexts strips them for cross-host/closed parents.
    for (const hostContexts of Object.values(remote)) {
      collectFromOrchestrationRecord(hostContexts, paneKeys, tabIds, true)
    }
  }
  if (live) {
    for (const entry of live.values()) {
      if (
        entry.orchestration &&
        isSubagentOrchestrationContext(entry.paneKey, entry.orchestration)
      ) {
        addSubagentPane(entry.paneKey, paneKeys, tabIds)
      }
    }
  }

  let matchers: SubagentTabMatchers
  if (paneKeys.size === 0 && tabIds.size === 0) {
    matchers = EMPTY_MATCHERS
  } else if (
    stateMatchersCache &&
    sameStringSet(stateMatchersCache.matchers.paneKeys, paneKeys) &&
    sameStringSet(stateMatchersCache.matchers.tabIds, tabIds)
  ) {
    matchers = stateMatchersCache.matchers
  } else {
    matchers = { paneKeys, tabIds }
  }

  stateMatchersCache = { visible, local, remote, live, matchers }
  return matchers
}

export function isHiddenSubagentTab(
  tab: Pick<Tab, 'contentType' | 'entityId' | 'id' | 'isPinned' | 'isSubagent'>,
  orchestrationOrMatchers: SubagentTabFilterInput
): boolean {
  if (tab.isPinned) {
    return false
  }
  if (tab.contentType === 'agent-session' && tab.isSubagent === true) {
    return true
  }
  const { paneKeys, tabIds } = resolveMatchers(orchestrationOrMatchers)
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
  orchestrationOrMatchers: SubagentTabFilterInput
): TabBarItem[] {
  const { paneKeys, tabIds } = resolveMatchers(orchestrationOrMatchers)
  if (
    paneKeys.size === 0 &&
    tabIds.size === 0 &&
    !items.some((item) => item.type === 'agent-session' && item.data.isSubagent === true)
  ) {
    return items
  }
  const filtered = items.filter((item) => {
    if (item.isPinned) {
      return true
    }
    if (item.type === 'agent-session') {
      return (
        item.data.isSubagent !== true &&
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
