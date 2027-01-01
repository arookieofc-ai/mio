import { setThenPersist } from './ui-preference-writes'
import type { UISlice, UISliceSet } from './ui-slice-contract'
import {
  DEFAULT_AGENTS_GROUP_BY,
  DEFAULT_AGENTS_READ_FILTER
} from '../../../../../shared/agent-status/presentation/agents-view-thread-filters'
import { normalizeVisibleExecutionHostIds } from '../../../../../shared/execution-host/execution-host'

/** Agents-view preferences; each setter persists immediately and stays separate from workspace-nav state. */
export function createAgentsViewPreferenceActions(set: UISliceSet): Partial<UISlice> {
  return {
    agentsVisibleHostIds: null,
    setAgentsVisibleHostIds: (ids) =>
      setThenPersist(set, { agentsVisibleHostIds: normalizeVisibleExecutionHostIds(ids) }),
    agentsFilterRepoIds: [],
    setAgentsFilterRepoIds: (ids) => {
      set({ agentsFilterRepoIds: ids })
      window.api.ui.set({ agentsFilterRepoIds: [...ids] }).catch(console.error)
    },
    agentsHideWorkspacesFromOtherDevices: false,
    setAgentsHideWorkspacesFromOtherDevices: (v) =>
      setThenPersist(set, { agentsHideWorkspacesFromOtherDevices: v }),
    agentsHideAutomationGeneratedWorkspaces: false,
    setAgentsHideAutomationGeneratedWorkspaces: (v) =>
      setThenPersist(set, { agentsHideAutomationGeneratedWorkspaces: v }),
    agentsHideCliCreatedWorkspaces: false,
    setAgentsHideCliCreatedWorkspaces: (v) =>
      setThenPersist(set, { agentsHideCliCreatedWorkspaces: v }),
    agentsShowChildAgents: false,
    setAgentsShowChildAgents: (v) => setThenPersist(set, { agentsShowChildAgents: v }),
    agentsCompactMode: true,
    setAgentsCompactMode: (v) => setThenPersist(set, { agentsCompactMode: v }),
    agentsShowSearch: true,
    setAgentsShowSearch: (v) => setThenPersist(set, { agentsShowSearch: v }),
    agentsReadFilter: DEFAULT_AGENTS_READ_FILTER,
    setAgentsReadFilter: (v) => setThenPersist(set, { agentsReadFilter: v }),
    agentsGroupBy: DEFAULT_AGENTS_GROUP_BY,
    setAgentsGroupBy: (v) => setThenPersist(set, { agentsGroupBy: v })
  }
}
