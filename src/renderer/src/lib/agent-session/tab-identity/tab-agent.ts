import {
  isTerminalLeafId,
  makePaneKey
} from '../../../../../shared/workspace-layout/stable-pane-id'
import { agentTypeToIconAgent } from '../../../../../shared/agent-status/presentation/agent-type-icon-agent'
import {
  firstTabAgentExcludingLeaf,
  selectCompletedTabAgentPanes,
  selectLiveTabAgentPanes
} from './tab-agent-status-index'
import type { AcceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import type { TerminalLayoutSnapshot } from '../../../../../shared/workspace-layout/terminal-tab-types'
import type { TerminalAgent } from '../../../../../shared/agent-status/identity/terminal-agent'

function tabAgentResolvers(mode: 'live' | 'completed') {
  const completed = mode === 'completed'
  const selectPanes = completed ? selectCompletedTabAgentPanes : selectLiveTabAgentPanes

  function focused(
    statuses: AcceptedAgentStatuses,
    layout: TerminalLayoutSnapshot | undefined,
    tabId: string
  ): TerminalAgent | null {
    const leaf = layout?.activeLeafId
    if (leaf && isTerminalLeafId(leaf)) {
      const entry = statuses.get(makePaneKey(tabId, leaf))
      return entry && (entry.state === 'done') === completed
        ? agentTypeToIconAgent(entry.agentType)
        : null
    }
    // Hook events can arrive while layout unmounts; fall back to any same-tab leaf.
    return firstTabAgentExcludingLeaf(selectPanes(statuses, tabId), undefined)
  }

  function sibling(
    statuses: AcceptedAgentStatuses,
    layout: TerminalLayoutSnapshot | undefined,
    tabId: string
  ): TerminalAgent | null {
    const leaf = layout?.activeLeafId
    return leaf && isTerminalLeafId(leaf)
      ? firstTabAgentExcludingLeaf(selectPanes(statuses, tabId), leaf)
      : null
  }

  return { focused, sibling }
}

/** Hook status is primary tab-icon identity, matching sidebar rows and OSC 133 exit cleanup. */
export const { focused: resolveFocusedTabAgent, sibling: resolveSiblingTabAgent } =
  tabAgentResolvers('live')

export const {
  focused: resolveFocusedCompletedTabAgent,
  sibling: resolveSiblingCompletedTabAgent
} = tabAgentResolvers('completed')
