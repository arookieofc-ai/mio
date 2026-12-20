import { refreshBotHost } from '@/lib/bot-host-refresh'
import { refreshRuntimeEnvironmentSshTargetMetadata } from '@/runtime/hosts/ssh/runtime-environment-ssh-state'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { OwnedWorktreeEvent } from '../../../store/host-catalog/endpoint-catalog-adoption'
import { runtimeExecutionOwner } from '../../../../../shared/execution-host/local-proxy-runtime-environment'
import { useAppStore } from '../../../store'
import { listNonRuntimeReposAddedSince } from '../../../store/slices/worktrees/listing/added-repo-worktree-listing'
import { refreshRemoteAgentOrchestration } from '@/runtime/agent-orchestration/remote-agent-orchestration'
import {
  createRuntimeProjectRefreshScheduler,
  refreshRuntimeProjectWorktreesAndLineage,
  type RuntimeProjectRefreshScheduler
} from './runtime-project-refresh-scheduler'

export function isRuntimeEventRepoKnown(event: OwnedWorktreeEvent): boolean {
  return (useAppStore.getState().repos ?? []).some((repo) => {
    if (repo.id !== event.repoId) {
      return false
    }
    const hostId = getRepoExecutionHostId(repo)
    return event.forceLocalOwner
      ? parseExecutionHostId(hostId)?.kind !== 'runtime'
      : hostId === event.executionHostId
  })
}

export async function ensureRuntimeEventRepoKnown(
  environmentId: string,
  event: OwnedWorktreeEvent
): Promise<void> {
  if (isRuntimeEventRepoKnown(event)) {
    return
  }
  const state = useAppStore.getState()
  await (event.forceLocalOwner
    ? state.fetchRepos({ runtimeEnvironmentId: null })
    : state.fetchRuntimeEnvironmentRepos(environmentId))
}

export async function fetchLocalReposAndListAdded(): Promise<void> {
  const { repos, fetchRepos } = useAppStore.getState()
  await fetchRepos({ runtimeEnvironmentId: null })
  const state = useAppStore.getState()
  // Before startup's scan settles the catalog may be partial; the scan itself lists repos added meanwhile.
  if (state.startupWorktreeRefreshCompleted) {
    listNonRuntimeReposAddedSince(state, repos)
  }
}

export async function refreshLocalProjectCatalog(): Promise<void> {
  await fetchLocalReposAndListAdded()
  const state = useAppStore.getState()
  const localOwner = { runtimeEnvironmentId: null }
  await state.fetchProjectGroups(localOwner)
  await state.fetchFolderWorkspaces(localOwner)
  await state.fetchWorktreeLineage({ forceLocalOwner: true })
}

export function createRuntimeProjectCatalogRefreshScheduler(): RuntimeProjectRefreshScheduler {
  return createRuntimeProjectRefreshScheduler({
    refresh: async (environmentId) => {
      const hostId = runtimeExecutionOwner(environmentId)
      void refreshBotHost(hostId)
      // Workers that started while this window was away, or the host slept, announced themselves to no one here.
      refreshRemoteAgentOrchestration(environmentId)
      if (hostId === LOCAL_EXECUTION_HOST_ID) {
        return refreshLocalProjectCatalog()
      }
      // Why: project events can reveal target CRUD, but known target states already arrive by push.
      void refreshRuntimeEnvironmentSshTargetMetadata(environmentId).catch(() => {})
      // Why: hosts without workspaceViewChanged still refresh their columns here.
      void useAppStore.getState().fetchHostWorkspaceStatuses(environmentId)
      const repos = await useAppStore.getState().fetchRuntimeEnvironmentRepos(environmentId)
      // Group/folder edits share reposChanged; refresh groups before folders to resolve their owners.
      const runtimeOwner = { runtimeEnvironmentId: environmentId }
      // Refresh catalogs/worktrees independently so two catalog RPC timeouts cannot delay lineage convergence.
      await Promise.all([
        (async () => {
          await useAppStore.getState().fetchProjectGroups(runtimeOwner)
          await useAppStore.getState().fetchFolderWorkspaces(runtimeOwner)
        })(),
        refreshRuntimeProjectWorktreesAndLineage(
          environmentId,
          repos,
          (repoId, options) => useAppStore.getState().fetchWorktrees(repoId, options),
          (options) => useAppStore.getState().fetchWorktreeLineage(options)
        )
      ])
    },
    onError: (error) => {
      console.error('Failed to refresh runtime projects:', error)
    }
  })
}
