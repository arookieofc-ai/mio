import { getFolderWorkspaceWorktree } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import { readInlineFolderLineage } from '../../../../../../shared/worktree/lineage/folder-lineage-parents'
import { getIndexedAllWorktrees, getIndexedWorktreesById } from '../listing/worktree-catalog-index'
import type { AppState } from '../../../types'
import { worktreeLocations } from '@/lib/workspace/ownership/worktree-catalog-locations'
import type { WorktreeWithInlineLineage } from '../../../../../../shared/worktree/lineage/workspace-lineage-graph'

export type CrossStoreLineageInputs = Pick<
  AppState,
  | 'worktreesByRepo'
  | 'worktreeLineageById'
  | 'crossStoreLineageByStoreKey'
  | 'ownLineageInstallationId'
  | 'removedRuntimeEnvironmentIds'
> &
  Partial<
    Pick<AppState, 'workspaceLineageByChildKey' | 'folderWorkspaces' | 'pendingSidebarParents'>
  >

type LineageRow = WorktreeWithInlineLineage & { workspaceLineage?: unknown }

export function collectLineageReplacements(
  previous: AppState['worktreesByRepo'],
  next: AppState['worktreesByRepo'],
  worktreeId: string,
  replacements: Worktree[]
): boolean {
  const locations = worktreeLocations(previous, worktreeId)
  if (!locations || worktreeId.startsWith('folder:')) {
    return false
  }
  if (Array.isArray(locations)) {
    for (const { bucket, position } of locations) {
      if (!preservesLineage(previous[bucket][position], next[bucket][position])) {
        return false
      }
    }
    for (const row of getIndexedWorktreesById(next, worktreeId)) {
      replacements.push(row)
    }
    return true
  }
  const { bucket, position } = locations
  const row = next[bucket][position]
  if (!preservesLineage(previous[bucket][position], row)) {
    return false
  }
  replacements.push(row)
  return true
}

function preservesLineage(before: LineageRow, after: LineageRow): boolean {
  return (
    before === after ||
    (before.id === after.id &&
      before.path === after.path &&
      before.hostId === after.hostId &&
      before.instanceId === after.instanceId &&
      before.runtimeOwnerEnvironmentId === after.runtimeOwnerEnvironmentId &&
      before.isArchived === after.isArchived &&
      before.lineage === after.lineage &&
      before.workspaceLineage === after.workspaceLineage)
  )
}

export function hasAnyOwnKey(record: Record<string, unknown> | undefined): boolean {
  if (!record) {
    return false
  }
  for (const key in record) {
    if (Object.hasOwn(record, key)) {
      return true
    }
  }
  return false
}

export function hasCrossStoreRecords(state: CrossStoreLineageInputs): boolean {
  // Partial store snapshots (tests, early boot) may lack the slice.
  const byStore = state.crossStoreLineageByStoreKey
  if (!byStore) {
    return false
  }
  for (const storeKey in byStore) {
    if (Object.hasOwn(byStore, storeKey) && hasAnyOwnKey(byStore[storeKey])) {
      return true
    }
  }
  return false
}

export function hasFolderParentRecords(
  state: CrossStoreLineageInputs,
  worktreesByRepo: AppState['worktreesByRepo'],
  folderWorkspaces: AppState['folderWorkspaces'] | undefined
): boolean {
  if ((folderWorkspaces?.length ?? 0) === 0) {
    return false
  }
  const byChild = state.workspaceLineageByChildKey
  if (byChild) {
    for (const key in byChild) {
      if (Object.hasOwn(byChild, key) && byChild[key].parentWorkspaceKey.startsWith('folder:')) {
        return true
      }
    }
  }
  // A paired server reports each row's own folder parent, which the merged records can miss.
  const allWorktrees = getIndexedAllWorktrees(worktreesByRepo)
  for (let i = 0; i < allWorktrees.length; i += 1) {
    if (readInlineFolderLineage(allWorktrees[i])) {
      return true
    }
  }
  return false
}

export function hasInlineParent(worktreesByRepo: AppState['worktreesByRepo']): boolean {
  const allWorktrees = getIndexedAllWorktrees(worktreesByRepo)
  for (let i = 0; i < allWorktrees.length; i += 1) {
    const row = allWorktrees[i]
    if ('lineage' in row && Boolean(row.lineage)) {
      return true
    }
  }
  return false
}

export function buildRowsByHostIdentity(
  worktreesByRepo: AppState['worktreesByRepo'],
  folderWorkspaces: AppState['folderWorkspaces'] | undefined
): Map<string, Worktree> {
  const rows = new Map<string, Worktree>()
  const allWorktrees = getIndexedAllWorktrees(worktreesByRepo)
  for (let i = 0; i < allWorktrees.length; i += 1) {
    const row = allWorktrees[i]
    rows.set(getWorktreeHostIdentity(row), row)
  }
  if (folderWorkspaces) {
    // Folder rows parent through their own records and through other stores' records.
    for (let i = 0; i < folderWorkspaces.length; i += 1) {
      const row = getFolderWorkspaceWorktree(folderWorkspaces[i])
      rows.set(getWorktreeHostIdentity(row), row)
    }
  }
  return rows
}

export type SidebarChildPosition = { parent: string; index: number }
export type SidebarChildren = ReadonlyMap<string, readonly Worktree[]>

export function replaceSidebarChildren(
  previous: SidebarChildren,
  pending: ReadonlyMap<SidebarChildPosition, Worktree>
): SidebarChildren {
  const result = new Map(previous)
  const updated = new Map<string, Worktree[]>()
  for (const [{ parent, index }, row] of pending) {
    let siblings = updated.get(parent)
    if (!siblings) {
      siblings = previous.get(parent)!.slice()
      updated.set(parent, siblings)
      result.set(parent, siblings)
    }
    siblings[index] = row
  }
  return result
}
