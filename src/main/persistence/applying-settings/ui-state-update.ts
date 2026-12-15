import { normalizeGitGraphFilters } from '../../../shared/git/history/git-graph-filters'
import type { PersistedState } from '../../../shared/mio-profiles/persisted-state-types'
import { getDefaultUIState } from '../../../shared/mio-profiles/constants'
import { normalizeExecutionHostScope } from '../../../shared/execution-host/execution-host'
import { workspaceHostScopeForVisibleHosts } from '../../../shared/workspace-view/workspace-host-visibility'
import { normalizeFeatureTipIds } from '../../../shared/feature-education/feature-tips'
import { normalizeContextualTourIds } from '../../../shared/feature-education/contextual-tours/contextual-tours'
import { normalizeFeatureInteractions } from '../../../shared/feature-education/interactions/feature-interactions'
import { mergeWorkspaceCleanupUIState } from '../../../shared/workspace-cleanup/workspace-cleanup-ui-state'
import { persistedUIValuesEqual } from '../../../shared/collections/persisted-ui-equality'
import { DEFAULT_ON_STATUS_BAR_FLAGS } from '../../../shared/status-bar/status-bar-defaults'
import {
  PROTECTED_SECRET_SLOT,
  type ProtectedSecretPersistence
} from '../../credentials/protected-secret-persistence'
import {
  normalizePersistedUIFields,
  normalizeRightSidebarExplorerView,
  normalizeRightSidebarTab
} from './ui-selection-normalization'
import {
  mergeContextualTourSeenIds,
  mergeFeatureTipSeenIds,
  mergeFeatureInteractions,
  stripMainOwnedTelemetryMarkerFromUI
} from './ui-interaction-merge'

export type UIUpdateOperations = {
  state: PersistedState
  removeRetainedBlob: (
    slot: Parameters<ProtectedSecretPersistence['removeRetainedBlob']>[0]
  ) => void
  setActiveView: (activeView: PersistedState['ui']['activeView'] | undefined) => boolean
  getUI: () => PersistedState['ui']
  scheduleSave: () => void
  notifyUIChanged: () => void
}

export function updatePersistedUI(
  operations: UIUpdateOperations,
  updates: Partial<PersistedState['ui']>
): void {
  const clearsProtectedSecret =
    'browserKagiSessionLink' in updates && !updates.browserKagiSessionLink
  if (clearsProtectedSecret) {
    operations.removeRetainedBlob(PROTECTED_SECRET_SLOT.browserKagiSessionLink)
  }
  const sanitizedUpdates = stripMainOwnedTelemetryMarkerFromUI(updates)
  const { activeView, ...durableUpdates } = sanitizedUpdates
  const activeViewChanged = operations.setActiveView(activeView)
  if (Object.keys(durableUpdates).length === 0) {
    if (activeViewChanged) {
      operations.notifyUIChanged()
    }
    return
  }
  const currentUI = {
    ...getDefaultUIState(),
    ...stripMainOwnedTelemetryMarkerFromUI(operations.state.ui)
  }
  const previousUI = {
    ...operations.getUI(),
    // Keep the legacy activeView for downgrade compatibility; the profile sidecar is authoritative.
    activeView: currentUI.activeView
  }
  const nextRightSidebarTab =
    sanitizedUpdates.rightSidebarTab !== undefined
      ? normalizeRightSidebarTab(sanitizedUpdates.rightSidebarTab)
      : normalizeRightSidebarTab(operations.state.ui?.rightSidebarTab)
  const nextRightSidebarExplorerView =
    sanitizedUpdates.rightSidebarExplorerView !== undefined
      ? normalizeRightSidebarExplorerView(
          sanitizedUpdates.rightSidebarExplorerView,
          nextRightSidebarTab
        )
      : sanitizedUpdates.rightSidebarTab === 'search'
        ? 'search'
        : normalizeRightSidebarExplorerView(
            operations.state.ui?.rightSidebarExplorerView,
            nextRightSidebarTab
          )
  const normalizedFields = normalizePersistedUIFields(operations.state.ui, durableUpdates)
  const nextUI = {
    ...currentUI,
    ...durableUpdates,
    ...(durableUpdates.statusBarItems !== undefined ? DEFAULT_ON_STATUS_BAR_FLAGS : {}),
    workspaceCleanup: mergeWorkspaceCleanupUIState(
      currentUI.workspaceCleanup,
      durableUpdates.workspaceCleanup
    ),
    ...normalizedFields,
    activeView: currentUI.activeView,
    rightSidebarTab: nextRightSidebarTab,
    rightSidebarExplorerView: nextRightSidebarExplorerView,
    // Paired clients may write only visible hosts; derive scope so all-hosts cannot override them.
    ...(sanitizedUpdates.visibleWorkspaceHostIds !== undefined &&
    sanitizedUpdates.workspaceHostScope === undefined
      ? {
          workspaceHostScope: workspaceHostScopeForVisibleHosts(
            normalizedFields.visibleWorkspaceHostIds,
            normalizeExecutionHostScope(currentUI.workspaceHostScope)
          )
        }
      : {}),
    gitGraphFiltersByWorktree:
      sanitizedUpdates.gitGraphFiltersByWorktree !== undefined
        ? normalizeGitGraphFilters(sanitizedUpdates.gitGraphFiltersByWorktree)
        : operations.state.ui?.gitGraphFiltersByWorktree,
    // Union dismissals so stale clients cannot revive one-time tips.
    featureTipsSeenIds:
      sanitizedUpdates.featureTipsSeenIds !== undefined
        ? mergeFeatureTipSeenIds(
            operations.state.ui?.featureTipsSeenIds,
            sanitizedUpdates.featureTipsSeenIds
          )
        : normalizeFeatureTipIds(operations.state.ui?.featureTipsSeenIds),
    // Union seen tours across stale renderer and paired-client snapshots.
    contextualToursSeenIds:
      sanitizedUpdates.contextualToursSeenIds !== undefined
        ? mergeContextualTourSeenIds(
            operations.state.ui?.contextualToursSeenIds,
            sanitizedUpdates.contextualToursSeenIds
          )
        : normalizeContextualTourIds(operations.state.ui?.contextualToursSeenIds),
    // Merge runtime interactions so stale renderer saves cannot erase them.
    featureInteractions:
      sanitizedUpdates.featureInteractions !== undefined
        ? mergeFeatureInteractions(
            operations.state.ui?.featureInteractions,
            sanitizedUpdates.featureInteractions
          )
        : normalizeFeatureInteractions(operations.state.ui?.featureInteractions)
  }
  // A sealed secret looks empty in memory; an explicit clear must still reach disk.
  if (!clearsProtectedSecret && persistedUIValuesEqual(previousUI, nextUI)) {
    if (activeViewChanged) {
      operations.notifyUIChanged()
    }
    return
  }
  operations.state.ui = nextUI
  operations.scheduleSave()
  operations.notifyUIChanged()
}
