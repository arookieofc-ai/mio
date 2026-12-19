import type { WorktreeOperationOwnerRecord } from './worktree-operation-route'
import type { WorktreeRuntimeOwnerState } from './worktree-runtime-owner-state'
import {
  sameWorkspaceDataExceptActivity,
  workspaceActivityRevisionOf
} from '@/store/workspaces/catalog/workspace-activity-revision'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

type WorktreeOwnerRows = Record<string, readonly WorktreeOperationOwnerRecord[]>
type DetectedOwnerRows = NonNullable<WorktreeRuntimeOwnerState['detectedWorktreesByRepo']>
type OwnerRowCatalog = Readonly<
  Record<string, WorktreeOwnerRows[string] | DetectedOwnerRows[string]>
>

const ownerRowTokens = new WeakMap<OwnerRowCatalog, object>()
// Weak so a removed catalog isn't pinned when nothing tokenizes a newer map.
let lastOwnerRows: { rows: WeakRef<WorktreeOwnerRows>; token: object } | null = null
const WORKTREE_OWNER_FIELDS = [
  'id',
  'repoId',
  'hostId',
  'runtimeOwnerEnvironmentId'
] as const satisfies readonly (keyof Required<WorktreeOperationOwnerRecord>)[]
type MissingWorktreeOwnerFields = Exclude<
  keyof Required<WorktreeOperationOwnerRecord>,
  (typeof WORKTREE_OWNER_FIELDS)[number]
>
const ALL_WORKTREE_OWNER_FIELDS_INCLUDED: MissingWorktreeOwnerFields extends never ? true : never =
  true

export function sameWorktreeRowOwner(
  a: WorktreeOperationOwnerRecord,
  b: WorktreeOperationOwnerRecord
): boolean {
  void ALL_WORKTREE_OWNER_FIELDS_INCLUDED
  return (
    a.id === b.id &&
    a.repoId === b.repoId &&
    a.hostId === b.hostId &&
    a.runtimeOwnerEnvironmentId === b.runtimeOwnerEnvironmentId
  )
}

/** Identity-first walk: a patch usually reuses every bucket and row but one, so this stays allocation-free on the hot path. */
function sameOwnerRows(a: WorktreeOwnerRows, b: WorktreeOwnerRows): boolean {
  if (sameWorkspaceDataExceptActivity(a, b)) {
    return true
  }
  const aBuckets = Object.keys(a)
  const bBuckets = Object.keys(b)
  if (aBuckets.length !== bBuckets.length) {
    return false
  }
  for (let bucketIndex = 0; bucketIndex < aBuckets.length; bucketIndex++) {
    const bucket = aBuckets[bucketIndex]
    if (bucket !== bBuckets[bucketIndex]) {
      return false
    }
    const aRows = a[bucket]
    const bRows = b[bucket]
    if (aRows === bRows) {
      continue
    }
    if (aRows.length !== bRows.length) {
      return false
    }
    for (let rowIndex = 0; rowIndex < aRows.length; rowIndex++) {
      const aRow = aRows[rowIndex]
      const bRow = bRows[rowIndex]
      if (aRow !== bRow && !sameWorktreeRowOwner(aRow, bRow)) {
        return false
      }
    }
  }
  return true
}

/** Equal tokens mean equal row ownership; rank/unread/activity patches keep the token, so owner consumers can skip them. */
export function worktreeOwnerRowsTokenOf(worktreesByRepo: WorktreeOwnerRows | undefined): unknown {
  if (!worktreesByRepo) {
    return worktreesByRepo
  }
  let token = ownerRowTokens.get(worktreesByRepo)
  if (!token) {
    const lastRows = lastOwnerRows?.rows.deref()
    token =
      lastOwnerRows && lastRows && sameOwnerRows(lastRows, worktreesByRepo)
        ? lastOwnerRows.token
        : {}
    lastOwnerRows = { rows: new WeakRef(worktreesByRepo), token }
    ownerRowTokens.set(worktreesByRepo, token)
  }
  return token
}

type OwnerCatalogs = Pick<
  WorktreeRuntimeOwnerState,
  'worktreesByRepo' | 'detectedWorktreesByRepo' | 'folderWorkspaces'
>

function ownerTokenOf(rows: OwnerRowCatalog): object {
  let token = ownerRowTokens.get(rows)
  if (!token) {
    token = {}
    ownerRowTokens.set(rows, token)
  }
  return token
}

export function hasWorktreeOwnerToken(rows: OwnerRowCatalog): boolean {
  return ownerRowTokens.has(rows)
}

export function carryWorktreeOwnerToken(previous: OwnerRowCatalog, next: OwnerRowCatalog): void {
  ownerRowTokens.set(next, ownerTokenOf(previous))
}

export function workspaceOwnerInputToken<T extends OwnerCatalogs>(state: T, key: keyof T): unknown {
  if (key === 'worktreesByRepo') {
    return worktreeOwnerRowsTokenOf(selectWorktreesByRepo(state))
  }
  if (key === 'detectedWorktreesByRepo') {
    const catalog = selectDetectedWorktreesByRepo(state)
    return catalog && ownerTokenOf(catalog)
  }
  if (key === 'folderWorkspaces') {
    const catalog = selectFolderWorkspaces(state)
    return catalog && workspaceActivityRevisionOf(catalog)
  }
  return state[key]
}
