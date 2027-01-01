import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import { readRuntimeWorktreeVisibilitySnapshot } from '../slices/settings/worktree-visibility-owner-settings'
import {
  claimHostCatalogFence,
  isHostCatalogFenceCurrent
} from '../host-catalog/host-catalog-fence'
import type { RepoSlice } from './repo-state'
import { fetchRepoCatalogForTarget } from './repo-catalog-merge'
import { getRuntimeTargetHostId } from '../../runtime/rpc/targets/runtime-client-target'
import { publishRepoCatalog } from './publish-repo-catalog'
import { scheduleSafeAutoForkSync } from './safe-auto-fork-sync'
import { noteLiveRepoCatalogApplied } from './saved-host-catalog-rows'

export function createRuntimeRepoCatalogActions(
  set: Parameters<StateCreator<AppState>>[0],
  get: Parameters<StateCreator<AppState>>[1]
): Pick<RepoSlice, 'fetchRuntimeEnvironmentRepos'> {
  return {
    fetchRuntimeEnvironmentRepos: async (environmentId) => {
      set((s) => ({ reposFetchGeneration: s.reposFetchGeneration + 1 }))
      const target = { kind: 'environment' as const, environmentId }
      const targetHostId = getRuntimeTargetHostId(target)
      const fence = claimHostCatalogFence(get, 'repos', target)
      try {
        const [catalog, visibilitySnapshot] = await Promise.all([
          fetchRepoCatalogForTarget(target, get().repos),
          readRuntimeWorktreeVisibilitySnapshot(environmentId)
        ])
        const visibilityDefaults = visibilitySnapshot.defaults
        if (!isHostCatalogFenceCurrent(get, fence)) {
          return []
        }
        const finalizedHostRepos = publishRepoCatalog(set, catalog, {
          isCurrent: () => isHostCatalogFenceCurrent(get, fence),
          visibility: (state) => {
            if (visibilityDefaults === undefined) {
              return {}
            }
            const worktreeVisibilityDefaultsByHost = {
              ...state.worktreeVisibilityDefaultsByHost,
              [targetHostId]: visibilityDefaults
            }
            if (!state.settings || state.settings.activeRuntimeEnvironmentId !== environmentId) {
              return { worktreeVisibilityDefaultsByHost }
            }
            const settings = { ...state.settings }
            if (visibilityDefaults) {
              settings.worktreeVisibilityDefaults = visibilityDefaults
            } else {
              delete settings.worktreeVisibilityDefaults
            }
            return {
              worktreeVisibilityDefaultsByHost,
              settings,
              worktreeVisibilityDefaultsSupportedRuntimeEnvironmentId: visibilityDefaults
                ? environmentId
                : null,
              worktreeVisibilitySourceDefaultsSupportedRuntimeEnvironmentId:
                visibilityDefaults && visibilitySnapshot.sourceDefaultsSupported
                  ? environmentId
                  : null
            }
          }
        })
        noteLiveRepoCatalogApplied(get, targetHostId)
        scheduleSafeAutoForkSync(finalizedHostRepos)
        return finalizedHostRepos
      } catch (err) {
        console.error(`Failed to fetch repos for runtime environment ${environmentId}:`, err)
        return []
      }
    }
  }
}
