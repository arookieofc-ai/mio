import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import { reconcileCatalogRows } from '../../../../shared/collections/catalog-row-reconcile'
import { mergeSshRepoReadoptions, reconcileReadoptedSshRepoRows } from './superseded-ssh-repo-rows'
import { runtimeTargetForOwnerEnvironment } from '../../runtime/rpc/targets/runtime-client-target'
import type { LocalRepoCatalogFetchOutcome } from './repo-catalog-fencing'
import type { RepoSlice } from './repo-state'
import {
  awaitLatestLocalRepoCatalogFetch,
  startLocalRepoCatalogFetch
} from './repo-catalog-fencing'
import {
  claimHostCatalogFence,
  isHostCatalogFenceCurrent
} from '../host-catalog/host-catalog-fence'
import {
  fetchRepoCatalogForTarget,
  filterSetupsForPrunedRepoRows,
  reconcileReadoptedSshWorktreeState
} from './repo-catalog-merge'
import {
  getProjectHostSetupOwnerKey,
  mergeProjectHostSetupCompatibility,
  projectCompatibilityFromRepos
} from '../../../../shared/project/catalog/project-compatibility-merge'
import { publishRepoCatalog } from './publish-repo-catalog'
import { scheduleSafeAutoForkSync } from './safe-auto-fork-sync'

export function createRepoCatalogActions(
  set: Parameters<StateCreator<AppState>>[0],
  get: Parameters<StateCreator<AppState>>[1]
): Pick<RepoSlice, 'recordSshRepoReadoptions' | 'fetchRepos' | 'awaitLocalRepoCatalogSettlement'> {
  return {
    recordSshRepoReadoptions: (readoptions) =>
      set((s) => {
        // Why: SshPane importConfig() often reports [] on every Manage-pane open.
        if (readoptions.length === 0 && s.pendingSshRepoReadoptions.length === 0) {
          return s
        }
        const pendingSshRepoReadoptions = mergeSshRepoReadoptions(
          s.pendingSshRepoReadoptions,
          readoptions
        )
        const reconciliation = reconcileReadoptedSshRepoRows(s.repos, pendingSshRepoReadoptions)
        const repos = reconciliation.repos
        const worktreeState = reconcileReadoptedSshWorktreeState(
          s,
          pendingSshRepoReadoptions,
          reconciliation.pendingReadoptions
        )
        const remainingSetups = filterSetupsForPrunedRepoRows(s.projectHostSetups, s.repos, repos)
        const compatibility = mergeProjectHostSetupCompatibility(
          projectCompatibilityFromRepos(repos),
          {
            projects: s.projects,
            setups: remainingSetups
          }
        )
        // All-repos readoption cannot use host-scoped merge. Reconcile always-allocating compat results to preserve unchanged catalog arrays and avoid selector churn.
        const projects = reconcileCatalogRows(
          s.projects,
          compatibility.projects,
          (project) => project.id
        )
        const projectHostSetups = reconcileCatalogRows(
          s.projectHostSetups,
          compatibility.projectHostSetups,
          getProjectHostSetupOwnerKey
        )
        return {
          repos,
          pendingSshRepoReadoptions: reconciliation.pendingReadoptions,
          ...worktreeState,
          projects,
          projectHostSetups
        }
      }),

    fetchRepos: async (options) => {
      const target = runtimeTargetForOwnerEnvironment(options.runtimeEnvironmentId)
      const settleLocalCatalog: (outcome: LocalRepoCatalogFetchOutcome) => void =
        target.kind === 'local' ? startLocalRepoCatalogFetch(get) : () => undefined
      let localCatalogOutcome: LocalRepoCatalogFetchOutcome = { status: 'fulfilled' }
      // Why: overlapping repos:changed fetches can resolve out of order; a stale one must not overwrite a newer result and resurrect deleted projects (#7020).
      set((s) => ({ reposFetchGeneration: s.reposFetchGeneration + 1 }))
      const fence = claimHostCatalogFence(get, 'repos', target)
      try {
        const catalog = await fetchRepoCatalogForTarget(
          target,
          get().repos,
          get().githubSourceCollections
        )
        // A newer same-host fetch or a replaced connection superseded us — drop this stale result.
        if (!isHostCatalogFenceCurrent(get, fence)) {
          return
        }
        const finalizedHostRepos = publishRepoCatalog(set, catalog, 'refresh')
        scheduleSafeAutoForkSync(finalizedHostRepos)
      } catch (err) {
        localCatalogOutcome = { status: 'rejected', reason: err }
        console.error('Failed to fetch repos:', err)
        if (options.throwOnError) {
          throw err
        }
      } finally {
        settleLocalCatalog(localCatalogOutcome)
      }
    },

    awaitLocalRepoCatalogSettlement: () => awaitLatestLocalRepoCatalogFetch(get)
  }
}
