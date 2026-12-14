import { getIndexedAllWorktrees } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import type { SidebarLineageParentIdentities } from '../../../../../../shared/sidebar-list/lineage/worktree-lineage-projection'
import type { WorktreeWithInlineLineage } from '../../../../../../shared/worktree/lineage/workspace-lineage-graph'
import type { WorktreeLineage } from '../../../../../../shared/worktree/lineage-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import {
  getWorktreeHostIdentity,
  getWorktreeIdFromHostIdentity
} from '../../../../../../shared/worktree/host-qualified-identity'

type WorktreesByRepo = Record<string, Worktree[]>

const sortedRowsByCatalog = new WeakMap<
  readonly Worktree[],
  { keys: string[]; sorted: readonly Worktree[] }
>()

export function indexSortedWorktrees(rows: readonly Worktree[], sorted: readonly Worktree[]) {
  const keys = sorted.map(getWorktreeHostIdentity)
  sortedRowsByCatalog.set(rows, { keys, sorted })
  return keys
}

export function getSortedWorktrees(rows: readonly Worktree[], keys: readonly string[]) {
  const indexed = sortedRowsByCatalog.get(rows)
  return indexed?.keys === keys ? indexed.sorted : undefined
}

type AncestorIndex = {
  lineageById?: Readonly<Record<string, WorktreeLineage>>
  resolved?: SidebarLineageParentIdentities
  ancestorByIdentity: ReadonlyMap<string, Worktree>
  lineageCandidateIds?: ReadonlySet<string>
}

const lineageAncestorIndexCache = new WeakMap<WorktreesByRepo, AncestorIndex>()

function getLineageCandidateIds(
  rows: readonly WorktreeWithInlineLineage[],
  lineageById: Readonly<Record<string, WorktreeLineage>>,
  resolved?: SidebarLineageParentIdentities
) {
  const ids = new Set<string>()
  if (resolved) {
    if (resolved.size * 2 >= rows.length) {
      return undefined
    }
    for (const [child, parent] of resolved) {
      ids.add(getWorktreeIdFromHostIdentity(child))
      ids.add(getWorktreeIdFromHostIdentity(parent))
    }
    return ids
  }
  for (const row of rows) {
    const record = Object.hasOwn(lineageById, row.id) ? lineageById[row.id] : undefined
    if (record || row.lineage) {
      ids.add(row.id)
      if (record) {
        ids.add(record.parentWorktreeId)
      }
      if (row.lineage) {
        ids.add(row.lineage.parentWorktreeId)
      }
      if (ids.size * 2 >= rows.length) {
        return undefined
      }
    }
  }
  return ids
}

export function getLineageAncestorIndex(
  worktreesByRepo: WorktreesByRepo,
  lineageById?: Readonly<Record<string, WorktreeLineage>>,
  resolved?: SidebarLineageParentIdentities
): AncestorIndex {
  const cached = lineageAncestorIndexCache.get(worktreesByRepo)
  if (cached && cached.lineageById === lineageById && cached.resolved === resolved) {
    return cached
  }
  const rows = getIndexedAllWorktrees(worktreesByRepo)
  const lineageCandidateIds = lineageById && getLineageCandidateIds(rows, lineageById, resolved)
  const ancestorByIdentity = new Map<string, Worktree>()
  for (const worktree of rows) {
    if (!worktree.isArchived && (!lineageCandidateIds || lineageCandidateIds.has(worktree.id))) {
      ancestorByIdentity.set(getWorktreeHostIdentity(worktree), worktree)
    }
  }
  const index = { lineageById, resolved, ancestorByIdentity, lineageCandidateIds }
  lineageAncestorIndexCache.set(worktreesByRepo, index)
  return index
}

/** Reuse ranks while the frozen sidebar sort array retains its identity. */
const sortedWorktreeRankIndexCache = new WeakMap<readonly string[], Map<string, number>>()

export function getSortedWorktreeRankIndex(sortedIds: readonly string[]): Map<string, number> {
  const cached = sortedWorktreeRankIndexCache.get(sortedIds)
  if (cached) {
    return cached
  }
  const index = new Map<string, number>()
  for (let rank = 0; rank < sortedIds.length; rank += 1) {
    index.set(sortedIds[rank], rank)
  }
  sortedWorktreeRankIndexCache.set(sortedIds, index)
  return index
}
