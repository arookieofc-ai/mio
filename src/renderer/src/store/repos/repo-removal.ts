import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { RepoSlice } from './repo-state'

export { countOpenRepoTerminalTabs, getKnownRepoWorktreeIds } from './repo-removal-targets'

export function createRepoRemovalActions(
  set: Parameters<StateCreator<AppState>>[0],
  get: Parameters<StateCreator<AppState>>[1]
): Pick<RepoSlice, 'removeProject'> {
  return {
    removeProject: (projectId, options) =>
      import('./repo-removal-actions').then(({ createRepoRemovalActions: create }) =>
        create(set, get).removeProject(projectId, options)
      )
  }
}
