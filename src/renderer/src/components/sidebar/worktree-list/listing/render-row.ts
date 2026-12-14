import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type {
  WorktreeOccurrence,
  WorktreeOccurrencePlan
} from '../../../../../../shared/sidebar-list/lineage/worktree-occurrence-plan'
import type { Row } from '../../../../../../shared/sidebar-list/row-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getFolderWorkspaceHostIdentity } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { LineageRowFrame } from './lineage-row-projection'
import { getProjectRowPermutation, positionsInProjectOrder } from './project-row-permutation'

export type RenderRow = HostSectionRow

const layoutByRows = new WeakMap<RenderRow[], RenderRow[]>()
type SidebarRowIndex = { rowKeys: string[]; rowIndexByKey: ReadonlyMap<string, number> }
const indexesByLayout = new WeakMap<readonly RenderRow[], SidebarRowIndex>()
type ItemRow = Extract<RenderRow, { type: 'item' }>
const itemKeys = new WeakMap<ItemRow, { identity: string; renderKey: string }>()

export function getSidebarLayoutRows(rows: RenderRow[]): RenderRow[] {
  return layoutByRows.get(rows) ?? rows
}

export function getSidebarHeaderLayout(rows: RenderRow[]): readonly RenderRow[] {
  const layout = getSidebarLayoutRows(rows)
  const order = getProjectRowPermutation(layout)
  return order?.sameGeometry ? order.original : layout
}

export function carrySidebarRowLayout(previous: RenderRow[], updated: RenderRow[]): void {
  if (updated !== previous) {
    layoutByRows.set(updated, getSidebarLayoutRows(previous))
  }
}

export function createSidebarRowIndex(rows: readonly RenderRow[]) {
  const order = getProjectRowPermutation(rows)
  const original = order && indexesByLayout.get(order.original)
  if (order && original?.rowIndexByKey.size === rows.length) {
    const rowKeys = original.rowKeys.slice()
    return {
      count: order.originalIndex.length,
      add(_row: RenderRow, index: number) {
        if (index < order.originalIndex.length) {
          rowKeys[index] = original.rowKeys[order.originalIndex[index]]
        }
      },
      finish() {
        const rowIndexByKey = positionsInProjectOrder(order, original.rowIndexByKey, rowKeys)
        const result = { rowKeys, rowIndexByKey }
        indexesByLayout.set(rows, result)
        return result
      }
    }
  }
  const rowKeys: string[] = []
  const rowIndexByKey = new Map<string, number>()
  return {
    count: rows.length,
    add(row: RenderRow, index: number) {
      const key = getRenderRowKey(row)
      rowKeys.push(key)
      rowIndexByKey.set(key, index)
    },
    finish() {
      const result = { rowKeys, rowIndexByKey }
      indexesByLayout.set(rows, result)
      return result
    }
  }
}

function worktreeRenderKey(rowKey: string) {
  return `wt:${rowKey}`
}

export function getSidebarItemKeys(row: ItemRow) {
  let keys = itemKeys.get(row)
  if (!keys) {
    keys = {
      identity: getWorktreeHostIdentity(row.worktree),
      renderKey: worktreeRenderKey(row.rowKey)
    }
    itemKeys.set(row, keys)
  }
  return keys
}

export function getCachedWorktreeRowIndex(rows: RenderRow[], rowKey: string) {
  const layout = getSidebarLayoutRows(rows)
  const current = indexesByLayout.get(layout)
  const key = worktreeRenderKey(rowKey)
  if (current) {
    return current.rowIndexByKey.get(key)
  }
  const order = getProjectRowPermutation(layout)
  const index = order && indexesByLayout.get(order.original)?.rowIndexByKey.get(key)
  return order && index !== undefined ? (order.currentIndex[index] ?? index) : undefined
}

export function refreshMemberRows(
  rows: Row[],
  prior: WorktreeOccurrencePlan<Worktree>,
  current: WorktreeOccurrencePlan<Worktree>
): Row[] | undefined {
  let next: Row[] | undefined
  let members: readonly WorktreeOccurrence<Worktree>[] | undefined
  let position = 0
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    if (row.type === 'header') {
      members = current.bySection.get(row.key)
      if (members === prior.bySection.get(row.key)) {
        members = undefined
      } else if (row.hostRepos || row.hostWorktreeIds || row.worktreeIds) {
        return undefined
      }
      position = 0
    } else if (members && row.type === 'item') {
      const occurrence = members[position++]
      if (!occurrence) {
        return undefined
      }
      if (occurrence === row.occurrence) {
        continue
      }
      const source = getCachedWorktreeRowIndex(rows, occurrence.key)
      const original = source === undefined ? undefined : rows[source]
      if (
        original?.type !== 'item' ||
        original.worktree !== occurrence.row ||
        original.rowKey !== occurrence.key ||
        original.sectionKey !== row.sectionKey
      ) {
        return undefined
      }
      next ??= rows.slice()
      next[index] =
        original.occurrence === occurrence
          ? original
          : { ...original, occurrence, isLastLineageChild: occurrence.isLastChild }
    }
  }
  return next ?? rows
}

export function buildOccurrencesByIdentity(
  rows: readonly RenderRow[],
  familyFrames?: readonly LineageRowFrame[]
): Map<string, number[]> {
  const occurrencesByIdentity = new Map<string, number[]>()
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (row.type !== 'item' && row.type !== 'folder-workspace') {
      continue
    }
    const frame = familyFrames?.[index]
    if (frame && frame.parent === null && frame.end === index && !row.lineageCollapsed) {
      continue
    }
    const identity =
      row.type === 'item'
        ? getSidebarItemKeys(row).identity
        : getFolderWorkspaceHostIdentity(row.folderWorkspace)
    const occurrences = occurrencesByIdentity.get(identity)
    if (occurrences) {
      occurrences.push(index)
    } else {
      occurrencesByIdentity.set(identity, [index])
    }
  }
  return occurrencesByIdentity
}

export function getRenderRowKey(row: RenderRow): string {
  if (row.type === 'host-header') {
    return `host:${row.hostId}`
  }
  if (row.type === 'header') {
    return row.hostId ? `hdr:${row.hostId}:${row.key}` : `hdr:${row.key}`
  }
  if (row.type === 'imported-worktrees-card') {
    return `imported:${row.key}`
  }
  if (row.type === 'new-external-worktrees-inbox') {
    return `inbox:${row.key}`
  }
  if (row.type === 'pending-creation') {
    return `pending:${row.creationId}`
  }
  if (row.type === 'folder-workspace') {
    return row.key
  }
  return getSidebarItemKeys(row).renderKey
}
