import { shallow } from 'zustand/shallow'
import type { WorktreeRuntimeOwnerState } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import type { AppState } from '../../types'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from './workspace-record-fields'

type WorkspaceInputs = Pick<AppState, 'worktreesByRepo' | 'detectedWorktreesByRepo'> &
  Partial<Pick<AppState, 'folderWorkspaces'>>
type WorkspaceCatalog = NonNullable<WorkspaceInputs[keyof WorkspaceInputs]>
type OwnerCatalog = NonNullable<WorktreeRuntimeOwnerState[keyof WorkspaceInputs]>
const revisions = new WeakMap<object, symbol>()

export function workspaceActivityRevisionOf(catalog: OwnerCatalog): symbol {
  let revision = revisions.get(catalog)
  if (!revision) {
    revision = Symbol()
    revisions.set(catalog, revision)
  }
  return revision
}

export function recordWorkspaceActivityBump<T extends WorkspaceCatalog>(
  previous: T,
  next: T
): void {
  if (previous !== next) {
    revisions.set(next, workspaceActivityRevisionOf(previous))
  }
}

function sameActivityRevision(previous: unknown, current: unknown): boolean {
  if (!previous || typeof previous !== 'object' || !current || typeof current !== 'object') {
    return false
  }
  const revision = revisions.get(previous)
  return revision !== undefined && revisions.get(current) === revision
}

export function sameWorkspaceDataExceptActivity(
  previous: OwnerCatalog | undefined,
  current: OwnerCatalog | undefined
): boolean {
  return previous === current || sameActivityRevision(previous, current)
}

export function sameWorkspaceOwnerInputs(
  previous: readonly unknown[],
  current: readonly unknown[],
  allowActivityChanges: boolean
): boolean {
  if (previous.length !== current.length) {
    return false
  }
  for (let index = 0; index < current.length; index++) {
    if (
      !Object.is(previous[index], current[index]) &&
      !(allowActivityChanges && sameActivityRevision(previous[index], current[index]))
    ) {
      return false
    }
  }
  return true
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
