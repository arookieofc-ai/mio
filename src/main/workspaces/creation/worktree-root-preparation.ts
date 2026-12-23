import { mkdir } from 'node:fs/promises'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import {
  computeWorkspaceRootAsync,
  getWorktreePathSettings
} from '../../ipc/worktrees/paths/worktree-logic'
import { getWorktreeCreationMirrorDistro } from '../execution-host/project-runtime-git-options'
import type { ProjectRuntimeResolutionStore } from '../execution-host/local-project-runtime-resolution'

// Match create's mirror-distro resolution so root preparation cannot target a different directory.
type WorktreeRootPreparationSettings = Pick<GlobalSettings, 'workspaceDir' | 'nestWorkspaces'> &
  Partial<Pick<GlobalSettings, 'localWindowsRuntimeDefault'>>
type WorktreeRootPreparationStore = {
  getSettings: () => WorktreeRootPreparationSettings
  getRepos: () => Repo[]
  getProjects?: ProjectRuntimeResolutionStore['getProjects']
}

export async function prepareLocalWorktreeRootForRepo(
  store: Pick<WorktreeRootPreparationStore, 'getSettings' | 'getProjects'>,
  repo: Repo
): Promise<void> {
  if (getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID || isFolderRepo(repo)) {
    return
  }

  try {
    const root = await computeWorkspaceRootAsync(
      repo.path,
      getWorktreePathSettings(
        repo,
        store.getSettings(),
        getWorktreeCreationMirrorDistro(store, repo)
      )
    )
    // Touch the current root to preflight macOS TCC; recomputed settings still scope access.
    await mkdir(root, { recursive: true })
  } catch (error) {
    console.warn(`[worktree-root] failed to prepare worktree root for ${repo.path}:`, error)
  }
}
