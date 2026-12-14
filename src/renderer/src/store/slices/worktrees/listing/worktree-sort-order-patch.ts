import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { WorktreeSortOrderUpdate } from '../../../../../../shared/worktree/metadata/sort-order-update'
import type { AppState } from '../../../types'
import { worktreeHostMatchOptions, worktreeMatchesHost } from './worktree-host-ownership'
import { selectWorktreesByRepo } from '../../../workspaces/catalog/workspace-record-fields'
import { applyWorktreeRowChanges } from '../metadata/worktree-meta-update-application'

export type WorktreeSortOrderPatch = {
  repoId: string
  hostId: ExecutionHostId
  sortOrders: readonly WorktreeSortOrderUpdate[]
}

/** One publication for many repo buckets; later patches win for a row patched twice. */
export function patchWorktreeSortOrderBatch(
  state: AppState,
  patches: readonly WorktreeSortOrderPatch[]
): Pick<AppState, 'worktreesByRepo' | 'sortOrderEpoch'> | AppState {
  const original = selectWorktreesByRepo(state)
  const changes = patches.flatMap(({ repoId, hostId, sortOrders }) => {
    if (!original[repoId] || sortOrders.length === 0) {
      return []
    }
    const lastById = new Map(sortOrders.map((entry) => [entry.worktreeId, entry]))
    const matchOptions = worktreeHostMatchOptions(state, repoId, hostId)
    return Array.from(lastById.values(), ({ worktreeId, sortOrder }) => ({
      worktreeId,
      sortOrder,
      repoId,
      hostId,
      matchOptions
    }))
  })
  const worktreesByRepo = applyWorktreeRowChanges(original, changes, (worktree, change) => {
    const { sortOrder, hostId, matchOptions } = change
    if (
      !Number.isFinite(sortOrder) ||
      worktree.sortOrder === sortOrder ||
      !worktreeMatchesHost(worktree, hostId, matchOptions)
    ) {
      return worktree
    }
    return { ...worktree, sortOrder }
  })
  return worktreesByRepo === original
    ? state
    : { worktreesByRepo, sortOrderEpoch: state.sortOrderEpoch + 1 }
}

/** False when a published row is missing here, so the listing needs a refetch rather than a patch. */
export function hasHostRowsForSortOrders(
  state: AppState,
  repoId: string,
  hostId: ExecutionHostId,
  sortOrders: readonly WorktreeSortOrderUpdate[]
): boolean {
  const matchOptions = worktreeHostMatchOptions(state, repoId, hostId)
  const ids = new Set(
    (selectWorktreesByRepo(state)[repoId] ?? [])
      .filter((worktree) => worktreeMatchesHost(worktree, hostId, matchOptions))
      .map((worktree) => worktree.id)
  )
  return sortOrders.every((entry) => ids.has(entry.worktreeId))
}

/** Valid published order entries, or null when an older or malformed host sent none. */
export function readPublishedSortOrders(value: unknown): WorktreeSortOrderUpdate[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const entries: WorktreeSortOrderUpdate[] = []
  for (const entry of value) {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !('worktreeId' in entry) ||
      !('sortOrder' in entry) ||
      typeof entry.worktreeId !== 'string' ||
      typeof entry.sortOrder !== 'number' ||
      !Number.isFinite(entry.sortOrder)
    ) {
      return null
    }
    entries.push({ worktreeId: entry.worktreeId, sortOrder: entry.sortOrder })
  }
  return entries
}
