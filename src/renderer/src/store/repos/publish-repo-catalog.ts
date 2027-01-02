import type { StoreApi } from 'zustand'
import type { AppState } from '../types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { applyManualRepoOrder } from '../../../../shared/repository/manual-repo-order'
import { getRepoHostIdentity } from '../../../../shared/repository/repo-host-identity'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { mergeFetchedHostProjectCatalog } from '../../../../shared/project/catalog/project-compatibility-host-merge'
import { filterSetupScriptPromptDismissalsToValidRepos } from '@/runtime/repo-hooks/setup-script-prompt'
import { arrayElementsUnchanged } from '../../lib/catalog-reconciliation/catalog-identity'
import { isRemovedRuntimeHostId } from '../host-catalog/removed-runtime-host-rows'
import { retainValidFilterRepoIds } from './repo-filter-selection'
import {
  withWslMovedRepoIds,
  withWslMovedSetupScriptDismissals
} from './wsl-moved-repo-ui-retention'
import {
  type FetchedRepoCatalog,
  filterSetupsForPrunedRepoRows,
  mergeFetchedRepoCatalog,
  reconcileFetchedCatalogWorktreeState,
  reconcileSupersededSshRepos
} from './repo-catalog-merge'

type RuntimeConnection = {
  isCurrent: () => boolean
  visibility: (state: AppState) => Partial<AppState>
}

export function publishRepoCatalog(
  set: StoreApi<AppState>['setState'],
  catalog: FetchedRepoCatalog,
  source: 'refresh' | 'all-hosts' | RuntimeConnection
): Repo[] {
  let hostRepos: Repo[] = []
  const connection = typeof source === 'object' ? source : null
  set((state) => {
    if (connection && !connection.isCurrent()) {
      return state
    }
    // A removed environment is tombstoned. One missing from an unhydrated host list is still live.
    if (isRemovedRuntimeHostId(catalog.hostId, state.removedRuntimeEnvironmentIds)) {
      return state
    }
    const merged = mergeFetchedRepoCatalog(catalog, state.repos)
    const reconciliation = reconcileSupersededSshRepos(merged.repos, state)
    const repos = applyManualRepoOrder(reconciliation.repos, state.manualRepoOrder)
    // All-host refresh validates saved filters only after every host answers.
    const valid =
      source === 'all-hosts'
        ? null
        : {
            ids: new Set(repos.map((repo) => repo.id)),
            owners: new Set(repos.map(getRepoHostIdentity))
          }
    const projects = mergeFetchedHostProjectCatalog({
      previous: {
        projects: state.projects,
        projectHostSetups: filterSetupsForPrunedRepoRows(
          state.projectHostSetups,
          merged.repos,
          repos
        )
      },
      fetched: catalog.projectHostSetupCompatibility,
      repos,
      hostId: merged.hostId
    })
    hostRepos = repos.filter((repo) => getRepoExecutionHostId(repo) === merged.hostId)
    return {
      repos,
      ...connection?.visibility(state),
      pendingSshRepoReadoptions: reconciliation.pendingReadoptions,
      ...reconcileFetchedCatalogWorktreeState(
        state,
        catalog,
        repos,
        reconciliation.pendingReadoptions
      ),
      ...projects,
      ...(connection || arrayElementsUnchanged(repos, state.repos)
        ? {}
        : { folderWorkspacePathStatuses: {} }),
      activeRepoId: valid
        ? state.activeRepoId && valid.ids.has(state.activeRepoId)
          ? state.activeRepoId
          : null
        : state.activeRepoId,
      filterRepoIds: valid
        ? retainValidFilterRepoIds(
            state.filterRepoIds,
            withWslMovedRepoIds(valid.ids, state.wslMovedProjects)
          )
        : state.filterRepoIds,
      setupScriptPromptDismissedRepoIds: valid
        ? withWslMovedSetupScriptDismissals(
            state.setupScriptPromptDismissedRepoIds,
            filterSetupScriptPromptDismissalsToValidRepos(
              state.setupScriptPromptDismissedRepoIds,
              valid.owners
            ),
            state.wslMovedProjects
          )
        : state.setupScriptPromptDismissedRepoIds
    }
  })
  return hostRepos
}
