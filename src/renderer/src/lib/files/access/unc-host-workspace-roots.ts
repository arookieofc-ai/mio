import type {
  FolderHostCatalog,
  FolderHostRepo
} from '../../../../../shared/folder-workspaces/folder-workspace-execution-host'
import type { ExecutionHostOwnerRow } from '../../../../../shared/execution-host/worktree-execution-host-resolution'
import type { Worktree } from '../../../../../shared/worktree/types'

type RootWorktree = Pick<Worktree, 'path' | 'repoId' | 'hostId' | 'runtimeOwnerEnvironmentId'>

// The Tauri path gate loads from inside store slices.
export type UncHostWorkspaceRootState = FolderHostCatalog<
  ExecutionHostOwnerRow & FolderHostRepo
> & {
  worktreesByRepo: Record<string, readonly RootWorktree[]>
}

let readWorkspaceRootState: () => UncHostWorkspaceRootState = () => ({
  repos: [],
  projectGroups: [],
  worktreesByRepo: {},
  folderWorkspaces: []
})

export function registerUncHostWorkspaceRootState(read: () => UncHostWorkspaceRootState): void {
  readWorkspaceRootState = read
}

export function uncHostWorkspaceRootState(): UncHostWorkspaceRootState {
  return readWorkspaceRootState()
}
