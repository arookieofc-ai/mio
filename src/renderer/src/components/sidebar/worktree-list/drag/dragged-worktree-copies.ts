import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '../../../../store/workspaces/catalog/workspace-record-fields'
import { groupedBy } from '../../../../../../shared/collections/grouped-by'
import type {
  WorkspaceStatus,
  WorkspaceStatusDefinition,
  Worktree
} from '../../../../../../shared/worktree/types'
import type { WorktreeMeta } from '../../../../../../shared/worktree/meta-types'
import { getFolderWorkspaceWorktree } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import {
  getWorktreeHostIdentity,
  getWorktreeIdFromHostIdentity
} from '../../../../../../shared/worktree/host-qualified-identity'
import type { AppState } from '../../../../store/types'
import type { WorktreeMetaBatchUpdate } from '../../../../store/slices/worktrees/metadata/worktree-meta-update-options'
import { getIndexedWorktreesById } from '../../../../store/slices/worktrees/listing/worktree-catalog-index'
import type { WorktreeDragSession } from './use-session'
import '../../workspace-status/presentation/workspace-status'
import { getWorkspaceStatus } from '../../../../../../shared/workspace/status/workspace-statuses'

/** The cards a drag picked up, by host: a twin on another host shares each card's id. */
export type DraggedWorktreeCopies = readonly Pick<Worktree, 'id' | 'hostId'>[]

export function draggedWorktreeCopiesOf(
  pressed: Worktree,
  selected: readonly Worktree[] | undefined,
  useSelection: boolean
): DraggedWorktreeCopies {
  return (useSelection && selected ? selected : [pressed]).map(({ id, hostId }) => ({ id, hostId }))
}

export function uniqueDraggedIds(copies: DraggedWorktreeCopies): string[] {
  return [...new Set(copies.map((copy) => copy.id))]
}

/** Host identities: the sidebar's drag slots and manual ranks keep same-id copies apart. */
export function uniqueDraggedKeys(copies: DraggedWorktreeCopies): string[] {
  return [...new Set(copies.map(getWorktreeHostIdentity))]
}

export function getWorktreeDragSelection(
  session: WorktreeDragSession,
  pickedCopies: DraggedWorktreeCopies,
  sourceGroupKey: string,
  worktreeKey: string
) {
  const draggedCopies = session.getReorderDraggedCopies(pickedCopies)
  const reorderDraggedKeys = uniqueDraggedKeys(draggedCopies)
  return {
    draggedCopies,
    reorderDraggedIds: uniqueDraggedIds(draggedCopies),
    reorderDraggedKeys,
    reorderUnitDraggedKeys: session.getReorderUnitDraggedKeys(
      sourceGroupKey,
      reorderDraggedKeys,
      worktreeKey
    )
  }
}

/** Which rows a drop may write for an id; empty means refuse, never guess a host. */
export type DropWriteRows = {
  /** Status is each card's own: the dragged copies (read fresh), else the id's only row. */
  status: (worktreeId: string) => readonly Worktree[]
  /** Manual order ranks each card by host identity, so only that copy. */
  orderByKey: (key: string) => readonly Worktree[]
}

const foldersByCatalog = new WeakMap<AppState['folderWorkspaces'], Map<string, Worktree[]>>()

export function dropWriteRows(
  state: Pick<AppState, 'worktreesByRepo' | 'folderWorkspaces'>,
  copies: DraggedWorktreeCopies | undefined
): DropWriteRows {
  const catalog = selectWorktreesByRepo(state)
  const folders = selectFolderWorkspaces(state)
  function rowsForId(id: string): readonly Worktree[] {
    const rows = getIndexedWorktreesById(catalog, id)
    if (folders.length === 0) {
      return rows
    }
    let byId = foldersByCatalog.get(folders)
    if (!byId) {
      byId = groupedBy(
        folders.map((folder) => getFolderWorkspaceWorktree(folder)),
        (row) => row.id
      )
      foldersByCatalog.set(folders, byId)
    }
    const matches = byId.get(id)
    return matches ? rows.concat(matches) : rows
  }
  const dragged = new Set((copies ?? []).map(getWorktreeHostIdentity))
  const draggedIds = new Set((copies ?? []).map((copy) => copy.id))
  return {
    status: (worktreeId) => {
      const rows = rowsForId(worktreeId)
      if (draggedIds.has(worktreeId)) {
        return rows.filter((row) => dragged.has(getWorktreeHostIdentity(row)))
      }
      return rows.length === 1 ? rows : []
    },
    orderByKey: (key) =>
      rowsForId(getWorktreeIdFromHostIdentity(key)).filter(
        (row) => getWorktreeHostIdentity(row) === key
      )
  }
}

export function collectDropWrites(args: {
  rowsFor: DropWriteRows
  statusIds: readonly string[]
  status: WorkspaceStatus | null
  workspaceStatuses: readonly WorkspaceStatusDefinition[]
  /** Manual ranks keyed by host identity. */
  orderUpdatesByKey: ReadonlyMap<string, { manualOrder: number }>
}): WorktreeMetaBatchUpdate[] {
  const writes = new Map<string, WorktreeMetaBatchUpdate>()
  const write = (row: Worktree, updates: Partial<WorktreeMeta>): void => {
    const key = getWorktreeHostIdentity(row)
    const entry = writes.get(key) ?? {
      worktreeId: row.id,
      updates: {},
      executionHostId: row.hostId ?? 'local'
    }
    entry.updates = { ...entry.updates, ...updates }
    writes.set(key, entry)
  }
  const { status } = args
  if (status !== null) {
    for (const worktreeId of args.statusIds) {
      for (const row of args.rowsFor.status(worktreeId)) {
        if (getWorkspaceStatus(row, args.workspaceStatuses) !== status) {
          write(row, { workspaceStatus: status })
        }
      }
    }
  }
  for (const [key, manualOrder] of args.orderUpdatesByKey) {
    for (const row of args.rowsFor.orderByKey(key)) {
      write(row, manualOrder)
    }
  }
  return [...writes.values()]
}
