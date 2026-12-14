import {
  getFolderWorkspaceHostIdentity,
  getFolderWorkspaceWorktree
} from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import { PINNED_GROUP_KEY } from '../../../../../../shared/sidebar-list/sections/group-keys'
import type {
  PinnedWorktreeDisplayPolicy,
  WorktreeRow
} from '../../../../../../shared/sidebar-list/row-types'
import type { VisibleWorktreeShortcutTarget } from '../listing/visible-worktrees'
import { getNaturalWorktreeKeys } from '../listing/natural-worktree-keys'
import { getSidebarItemKeys } from '../listing/render-row'
import {
  getProjectRowPermutation,
  positionsInProjectOrder,
  type ProjectRowPermutation
} from '../listing/project-row-permutation'

export type RenderedWorkspaceRow = Pick<WorktreeRow, 'worktree' | 'repo' | 'rowKey'>

function forEachRenderedWorkspaceRow(
  rows: readonly HostSectionRow[],
  pinnedDisplayPolicy: PinnedWorktreeDisplayPolicy,
  visitItem: (row: WorktreeRow, index: number, identity: string) => void,
  visitFolderWorkspace: (
    row: Extract<HostSectionRow, { type: 'folder-workspace' }>,
    index: number
  ) => void,
  itemIndexes?: Map<string, number>
): void {
  let nonPinnedIdentities: Set<string> | undefined
  const emitted = itemIndexes ?? new Map<string, number>()
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    if (row.type === 'item') {
      const { identity } = getSidebarItemKeys(row)
      if (row.sectionKey === PINNED_GROUP_KEY && pinnedDisplayPolicy !== 'single-location') {
        nonPinnedIdentities ??= getNaturalWorktreeKeys(rows)
        if (nonPinnedIdentities.has(identity)) {
          continue
        }
      }
      if (emitted.has(identity)) {
        continue
      }
      emitted.set(identity, index)
      visitItem(row, index, identity)
    } else if (row.type === 'folder-workspace') {
      visitFolderWorkspace(row, index)
    }
  }
}

type SelectionOrder = {
  indexByKey: ReadonlyMap<string, number>
  ids: string[]
  identities: string[]
  targets: VisibleWorktreeShortcutTarget[]
}

type ProjectSelection = SelectionOrder & {
  policy: PinnedWorktreeDisplayPolicy
  itemSlots?: Int32Array
}

const projectSelections = new WeakMap<readonly HostSectionRow[], ProjectSelection>()

function reorderSelection(
  order: ProjectRowPermutation,
  original: ProjectSelection
): SelectionOrder {
  if (!original.itemSlots) {
    original.itemSlots = new Int32Array(order.original.length).fill(-1)
    let slot = 0
    for (const index of original.indexByKey.values()) {
      original.itemSlots[index] = slot++
    }
  }
  const ids = original.ids.slice()
  const targets = original.targets.slice()
  const identities = original.identities.slice()
  let target = 0
  for (let index = 0; index < order.originalIndex.length; index++) {
    const source = original.itemSlots[order.originalIndex[index]]
    if (source !== -1) {
      ids[target] = original.ids[source]
      targets[target] = original.targets[source]
      identities[target++] = original.identities[source]
    }
  }
  return {
    indexByKey: positionsInProjectOrder(order, original.indexByKey, identities),
    ids,
    identities,
    targets
  }
}

export function getSidebarSelectionOrder(
  rows: readonly HostSectionRow[],
  pinnedDisplayPolicy: PinnedWorktreeDisplayPolicy
): SelectionOrder {
  const order = getProjectRowPermutation(rows)
  const original = order && projectSelections.get(order.original)
  if (order && original?.policy === pinnedDisplayPolicy) {
    return reorderSelection(order, original)
  }
  let chipKeysByIdentity: Map<string, string> | undefined
  let hasFolders = false
  let itemCount = 0
  for (const row of rows) {
    if (row.type === 'item') {
      itemCount++
      if (row.lineageGroupKey && row.lineageChildCount > 0) {
        chipKeysByIdentity ??= new Map()
        chipKeysByIdentity.set(getSidebarItemKeys(row).identity, row.lineageGroupKey)
      }
    } else if (row.type === 'folder-workspace') {
      hasFolders = true
    }
  }
  const indexByKey = new Map<string, number>()
  const ids = new Set<string>()
  const targets: VisibleWorktreeShortcutTarget[] = []
  function add(worktree: Worktree, index: number, identity: string) {
    if (hasFolders && !indexByKey.has(identity)) {
      indexByKey.set(identity, index)
    }
    ids.add(worktree.id)
    const lineageGroupKey = chipKeysByIdentity?.get(identity)
    const target: VisibleWorktreeShortcutTarget = worktree.hostId
      ? { id: worktree.id, executionHostId: worktree.hostId }
      : { id: worktree.id }
    if (lineageGroupKey) {
      target.lineageGroupKey = lineageGroupKey
    }
    targets.push(target)
  }
  forEachRenderedWorkspaceRow(
    rows,
    pinnedDisplayPolicy,
    (row, index, identity) => add(row.worktree, index, identity),
    (row, index) => {
      const worktree = getFolderWorkspaceWorktree(row.folderWorkspace)
      add(worktree, index, getWorktreeHostIdentity(worktree))
    },
    hasFolders ? undefined : indexByKey
  )
  const result = { indexByKey, ids: [...ids], identities: [...indexByKey.keys()], targets }
  if (!order && !hasFolders && ids.size === itemCount) {
    projectSelections.set(rows, { ...result, policy: pinnedDisplayPolicy })
  }
  return result
}

export function getRenderedWorkspaceRowsInSidebarOrder(
  rows: readonly HostSectionRow[],
  pinnedDisplayPolicy: PinnedWorktreeDisplayPolicy
): RenderedWorkspaceRow[] {
  const renderedRows: RenderedWorkspaceRow[] = []
  forEachRenderedWorkspaceRow(
    rows,
    pinnedDisplayPolicy,
    (row) => {
      renderedRows.push({ worktree: row.worktree, repo: row.repo, rowKey: row.rowKey })
    },
    (row) => {
      renderedRows.push({
        worktree: getFolderWorkspaceWorktree(row.folderWorkspace),
        repo: undefined,
        rowKey: getFolderWorkspaceHostIdentity(row.folderWorkspace)
      })
    }
  )
  return renderedRows
}

export function getRenderedWorktreesInSidebarOrder(
  rows: readonly HostSectionRow[],
  pinnedDisplayPolicy: PinnedWorktreeDisplayPolicy
): Worktree[] {
  const renderedWorktrees: Worktree[] = []
  forEachRenderedWorkspaceRow(
    rows,
    pinnedDisplayPolicy,
    (row) => {
      renderedWorktrees.push(row.worktree)
    },
    (row) => {
      renderedWorktrees.push(getFolderWorkspaceWorktree(row.folderWorkspace))
    }
  )
  return renderedWorktrees
}
