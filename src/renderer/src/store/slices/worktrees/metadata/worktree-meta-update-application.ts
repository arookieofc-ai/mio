import type { WorktreeMeta } from '../../../../../../shared/worktree/meta-types'
import { getRepoIdFromWorktreeId } from '../../../../../../shared/worktree/id'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { worktreeRowMatchesMetaHost } from '../listing/worktree-meta-host-match'
import { branchName } from '@/lib/source-control/branches/branch-name'
import { normalizeWorkspaceAttachmentUpdate } from '../../../../../../shared/workspace-attachments/workspace-attachments'
import { updateIndexedWorktreeRows } from '@/lib/workspace/ownership/worktree-catalog-locations'
import { carryWorktreeSnapshot } from '../listing/worktree-catalog-index'
import { carrySidebarLineage } from './cross-store-lineage-parents'
import type { WorktreeMetaBatchUpdate } from './worktree-meta-update-options'

type RequiredKey<T> = { [K in keyof T]-?: undefined extends T[K] ? never : K }[keyof T]

// Spread keys with undefined intentionally erase optional metadata; protect required Worktree fields from optimistic erasure.
const ERASURE_PROTECTED_KEYS: Record<Extract<RequiredKey<Worktree>, keyof WorktreeMeta>, true> = {
  displayName: true,
  comment: true,
  linkedIssue: true,
  linkedPR: true,
  linkedLinearIssue: true,
  isArchived: true,
  isUnread: true,
  isPinned: true,
  sortOrder: true,
  lastActivityAt: true
}

export type PreparedWorktreeMetaUpdate = WorktreeMetaBatchUpdate & {
  repoId: string
  hasLinkedFields: boolean
}

function isProtectedField(key: string): key is keyof typeof ERASURE_PROTECTED_KEYS {
  return Object.hasOwn(ERASURE_PROTECTED_KEYS, key)
}

export function prepareWorktreeMetaUpdate(
  change: WorktreeMetaBatchUpdate
): PreparedWorktreeMetaUpdate {
  let updates = change.updates
  let hasLinkedFields = false
  for (const key in change.updates) {
    if (!Object.hasOwn(change.updates, key)) {
      continue
    }
    if (isProtectedField(key) && change.updates[key] === undefined) {
      if (updates === change.updates) {
        updates = { ...updates }
      }
      delete updates[key]
    } else if (key.startsWith('linked')) {
      hasLinkedFields = true
    }
  }
  return { ...change, repoId: getRepoIdFromWorktreeId(change.worktreeId), updates, hasLinkedFields }
}

export function applyWorktreeRowUpdate<Row extends Worktree>(
  worktree: Row,
  { updates, executionHostId, hasLinkedFields }: PreparedWorktreeMetaUpdate
): Row {
  if (!worktreeRowMatchesMetaHost(worktree, executionHostId)) {
    return worktree
  }
  if (
    updates.lastActivityAt !== undefined &&
    Object.is(worktree.lastActivityAt, updates.lastActivityAt) &&
    Object.keys(updates).length === 1
  ) {
    return worktree
  }

  const fields = hasLinkedFields ? normalizeWorkspaceAttachmentUpdate(worktree, updates) : updates
  const next = { ...worktree, ...fields }
  if (updates.displayNameIsPinned !== undefined) {
    next.displayNameMode = updates.displayNameIsPinned ? 'fixed' : 'automatic'
    if (updates.displayNameIsPinned === false && !updates.displayName?.trim()) {
      const automaticName = branchName(next.branch)
      // A detached worktree has no branch-derived label; keep the old text until the host
      // projection supplies its repo/path fallback instead of flashing an empty sidebar row.
      next.displayName = automaticName || worktree.displayName
    }
  }
  return next
}

export function applyWorktreeRowChanges<Change extends { worktreeId: string; repoId: string }>(
  worktreesByRepo: Record<string, Worktree[]>,
  changes: readonly Change[],
  apply: (row: Worktree, change: Change) => Worktree
): Record<string, Worktree[]> {
  const next = updateIndexedWorktreeRows(
    worktreesByRepo,
    changes,
    (rows) => rows,
    (_, rows) => rows,
    (row, change, bucket) => (bucket === change.repoId ? apply(row, change) : row)
  )
  carryWorktreeSnapshot(worktreesByRepo, next, changes)
  carrySidebarLineage(worktreesByRepo, next, changes)
  return next
}

export function applyWorktreeMetaBatch(
  worktreesByRepo: Record<string, Worktree[]>,
  changes: readonly PreparedWorktreeMetaUpdate[]
): Record<string, Worktree[]> {
  return applyWorktreeRowChanges(worktreesByRepo, changes, applyWorktreeRowUpdate)
}

export function applyWorktreeUpdates(
  worktreesByRepo: Record<string, Worktree[]>,
  worktreeId: string,
  updates: Partial<WorktreeMeta>,
  executionHostId?: ExecutionHostId
): Record<string, Worktree[]> {
  return applyWorktreeMetaBatch(worktreesByRepo, [
    prepareWorktreeMetaUpdate({ worktreeId, updates, executionHostId })
  ])
}
