import {
  ALL_GROUP_KEY,
  PINNED_GROUP_KEY
} from '../../../../../../shared/sidebar-list/sections/group-keys'
import { getNaturalWorktreeKeys } from '../listing/natural-worktree-keys'
import { getProjectRowPermutation, indexInProjectOrder } from '../listing/project-row-permutation'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { WorktreeDragGroup } from './worktree-manual-order'
import { isFolderLaneSectionKey } from '../../../../../../shared/sidebar-list/folders/folder-workspace-occurrences'

/** Group members are host identities: same-id copies on two machines are separate cards to reorder.
 * Rows nested under a folder workspace group by their folder's lane, as getWorktreeDragIndexes keys
 * them; every other row groups under the header above it. */
export function getWorktreeDragGroups(rows: HostSectionRow[]): WorktreeDragGroup[] {
  const groups: WorktreeDragGroup[] = []
  let currentKey: string | null = null
  let currentIds: string[] | null = null
  let folderLaneIds: Map<string, string[]> | undefined
  let naturalWorktreeKeys: Set<string> | undefined

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    if (row.type === 'header') {
      currentKey = row.key
      currentIds = null
      continue
    }
    if (
      row.type === 'host-header' ||
      row.type === 'imported-worktrees-card' ||
      row.type === 'new-external-worktrees-inbox' ||
      row.type === 'pending-creation' ||
      row.type === 'folder-workspace'
    ) {
      continue
    }
    const worktreeKey = getWorktreeHostIdentity(row.worktree)
    if (row.sectionKey === PINNED_GROUP_KEY) {
      naturalWorktreeKeys ??= getNaturalWorktreeKeys(rows)
      if (naturalWorktreeKeys.has(worktreeKey)) {
        continue
      }
    }
    if (isFolderLaneSectionKey(row.sectionKey)) {
      folderLaneIds ??= new Map<string, string[]>()
      let ids = folderLaneIds.get(row.sectionKey)
      if (!ids) {
        ids = []
        folderLaneIds.set(row.sectionKey, ids)
        groups.push({ key: row.sectionKey, worktreeIds: ids })
      }
      ids.push(worktreeKey)
      continue
    }
    if (!currentIds) {
      currentIds = []
      groups.push({ key: currentKey ?? ALL_GROUP_KEY, worktreeIds: currentIds })
    }
    currentIds.push(worktreeKey)
  }

  return groups
}

type DragIndexes = {
  groupKeyByRowKey: ReadonlyMap<string, string>
  groupIndexByRowKey: ReadonlyMap<string, number>
}

const projectDragIndexes = new WeakMap<readonly HostSectionRow[], DragIndexes>()

export function getWorktreeDragIndexes(rows: readonly HostSectionRow[]): DragIndexes {
  const order = getProjectRowPermutation(rows)
  const original = order && projectDragIndexes.get(order.original)
  if (order && original) {
    function* keys(): MapIterator<string> {
      for (const row of rows) {
        if (row.type === 'item') {
          yield row.rowKey
        }
      }
    }
    return {
      groupKeyByRowKey: indexInProjectOrder(original.groupKeyByRowKey, keys),
      groupIndexByRowKey: indexInProjectOrder(
        original.groupIndexByRowKey,
        keys,
        (key) => order.itemPositions?.get(key) ?? original.groupIndexByRowKey.get(key)
      )
    }
  }
  const groupKeyByRowKey = new Map<string, string>()
  const groupIndexByRowKey = new Map<string, number>()
  let itemCount = 0
  let withinSection = true
  let groupIndexes: Map<string, number> | undefined
  let lastSectionKey: string | undefined
  let lastSectionCount = 0
  let naturalWorktreeKeys: Set<string> | undefined
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    if (row.type === 'header') {
      if (lastSectionKey !== undefined && lastSectionKey !== row.key) {
        ;(groupIndexes ??= new Map()).set(lastSectionKey, lastSectionCount)
      }
      lastSectionKey = row.key
      lastSectionCount = 0
      groupIndexes?.set(row.key, 0)
      continue
    }
    if (row.type !== 'item') {
      continue
    }
    itemCount++
    if (row.sectionKey === PINNED_GROUP_KEY) {
      naturalWorktreeKeys ??= getNaturalWorktreeKeys(rows)
      if (naturalWorktreeKeys.has(getWorktreeHostIdentity(row.worktree))) {
        continue
      }
    }
    const sectionKey = row.sectionKey
    if (sectionKey !== lastSectionKey) {
      withinSection = false
      if (lastSectionKey !== undefined) {
        ;(groupIndexes ??= new Map()).set(lastSectionKey, lastSectionCount)
      }
      lastSectionKey = sectionKey
      lastSectionCount = groupIndexes?.get(sectionKey) ?? 0
    }
    groupKeyByRowKey.set(row.rowKey, sectionKey)
    groupIndexByRowKey.set(row.rowKey, lastSectionCount)
    lastSectionCount += 1
  }
  const indexes = { groupKeyByRowKey, groupIndexByRowKey }
  if (!order && withinSection && groupKeyByRowKey.size === itemCount) {
    projectDragIndexes.set(rows, indexes)
  }
  return indexes
}
