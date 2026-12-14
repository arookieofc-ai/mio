import { shallow } from 'zustand/shallow'
import type { AppState } from '../../types'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from './workspace-record-fields'

type WorkspaceInputs = Pick<AppState, 'worktreesByRepo' | 'detectedWorktreesByRepo'> &
  Partial<Pick<AppState, 'folderWorkspaces'>>
type WorkspaceCatalog = NonNullable<WorkspaceInputs[keyof WorkspaceInputs]>
const revisions = new WeakMap<WorkspaceCatalog, symbol>()

export function recordWorkspaceActivityBump<T extends WorkspaceCatalog>(
  previous: T,
  next: T
): void {
  if (previous === next) {
    return
  }
  let revision = revisions.get(previous)
  if (!revision) {
    revision = Symbol()
    revisions.set(previous, revision)
  }
  revisions.set(next, revision)
}

export function sameWorkspaceDataExceptActivity(
  previous: WorkspaceCatalog | undefined,
  current: WorkspaceCatalog | undefined
): boolean {
  if (previous === current) {
    return true
  }
  const revision = previous && revisions.get(previous)
  return revision !== undefined && current !== undefined && revisions.get(current) === revision
}

export function shallowExceptWorkspaceActivity<T extends WorkspaceInputs>(before: T, after: T) {
  if (shallow(before, after)) {
    return true
  }
  const worktreesByRepo = selectWorktreesByRepo(after)
  const detectedWorktreesByRepo = selectDetectedWorktreesByRepo(after)
  const folderWorkspaces = selectFolderWorkspaces(after)
  if (
    !sameWorkspaceDataExceptActivity(selectWorktreesByRepo(before), worktreesByRepo) ||
    !sameWorkspaceDataExceptActivity(
      selectDetectedWorktreesByRepo(before),
      detectedWorktreesByRepo
    ) ||
    !sameWorkspaceDataExceptActivity(selectFolderWorkspaces(before), folderWorkspaces)
  ) {
    return false
  }
  return shallow(
    {
      ...before,
      worktreesByRepo,
      detectedWorktreesByRepo,
      ...(folderWorkspaces && { folderWorkspaces })
    },
    after
  )
}
