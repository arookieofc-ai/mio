import { createAppActionSelector } from '../app-action-selector'
import type { AppState } from '../../store/types'

export type StartupActions = Pick<
  AppState,
  | 'fetchReposForAllHosts'
  | 'awaitLocalRepoCatalogSettlement'
  | 'fetchProjectGroupsForAllHosts'
  | 'fetchFolderWorkspacesForAllHosts'
  | 'fetchAllWorktrees'
  | 'fetchWorktrees'
  | 'fetchWorktreeLineage'
  | 'fetchMioProfiles'
  | 'fetchSettings'
  | 'awaitOwnerWorktreeVisibilityDefaultsHydration'
  | 'fetchKeybindings'
  | 'initGitHubCache'
  | 'hydrateWorkspaceSession'
  | 'hydrateTabsSession'
  | 'hydrateEditorSession'
  | 'hydrateBrowserSession'
  | 'fetchBrowserSessionProfiles'
  | 'reconnectPersistedTerminals'
  | 'setTerminalStartupRestorationReady'
  | 'setDeferredSshReconnectTargets'
  | 'removeDeferredSshReconnectTarget'
  | 'setSshConnectionState'
  | 'hydratePersistedUI'
  | 'setHydrationSucceeded'
  | 'pruneLastVisitedTimestamps'
  | 'seedActiveWorktreeLastVisitedIfMissing'
>

export const selectStartupActions = createAppActionSelector<StartupActions>((state) => ({
  fetchReposForAllHosts: state.fetchReposForAllHosts,
  awaitLocalRepoCatalogSettlement: state.awaitLocalRepoCatalogSettlement,
  fetchProjectGroupsForAllHosts: state.fetchProjectGroupsForAllHosts,
  fetchFolderWorkspacesForAllHosts: state.fetchFolderWorkspacesForAllHosts,
  fetchAllWorktrees: state.fetchAllWorktrees,
  fetchWorktrees: state.fetchWorktrees,
  fetchWorktreeLineage: state.fetchWorktreeLineage,
  fetchMioProfiles: state.fetchMioProfiles,
  fetchSettings: state.fetchSettings,
  awaitOwnerWorktreeVisibilityDefaultsHydration:
    state.awaitOwnerWorktreeVisibilityDefaultsHydration,
  fetchKeybindings: state.fetchKeybindings,
  initGitHubCache: state.initGitHubCache,
  hydrateWorkspaceSession: state.hydrateWorkspaceSession,
  hydrateTabsSession: state.hydrateTabsSession,
  hydrateEditorSession: state.hydrateEditorSession,
  hydrateBrowserSession: state.hydrateBrowserSession,
  fetchBrowserSessionProfiles: state.fetchBrowserSessionProfiles,
  reconnectPersistedTerminals: state.reconnectPersistedTerminals,
  setTerminalStartupRestorationReady: state.setTerminalStartupRestorationReady,
  setDeferredSshReconnectTargets: state.setDeferredSshReconnectTargets,
  removeDeferredSshReconnectTarget: state.removeDeferredSshReconnectTarget,
  setSshConnectionState: state.setSshConnectionState,
  hydratePersistedUI: state.hydratePersistedUI,
  setHydrationSucceeded: state.setHydrationSucceeded,
  pruneLastVisitedTimestamps: state.pruneLastVisitedTimestamps,
  seedActiveWorktreeLastVisitedIfMissing: state.seedActiveWorktreeLastVisitedIfMissing
}))
