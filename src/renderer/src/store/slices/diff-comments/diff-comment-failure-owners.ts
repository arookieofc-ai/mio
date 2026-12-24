import type { AppState } from '../../types'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import { findCopyRows } from './worktree-diff-comments-selector'
import { findOwnedFolder, type DiffCommentOwner } from './diff-comment-owner'
import { readDiffCommentsFromHost } from './diff-comment-host-write'
import { diffCommentSendKey } from '@/components/notes/delivery/notes-send-in-flight'

// Why: a failed write may still have landed, so until a write succeeds this copy can't name what the host holds.
// What the failed writes changed tells their landed result apart from another client's edit or delete.
type FailedWrites = { owner: DiffCommentOwner; versions: Set<string>; removedIds: Set<string> }
const failedWritesByCopy = new Map<string, FailedWrites>()
function noteVersion(owner: DiffCommentOwner, note: DiffComment): string {
  return `${diffCommentSendKey(owner, note)}@${note.sentAt ?? ''}`
}

function hasOwnedCopy(state: AppState, owner: DiffCommentOwner): boolean {
  if (owner.kind === 'folder') {
    return findOwnedFolder(state, owner) !== null
  }
  return findCopyRows(state, owner.worktreeId, owner.authority).length > 0
}

export function resolveDiffCommentsBaseAfterFailure(args: {
  floorKey: string
  owner: DiffCommentOwner
  floor: DiffComment[]
  requested: DiffComment[]
  normalize: (comment: DiffComment) => DiffComment
}): DiffComment[] | undefined | Promise<DiffComment[]> {
  const { floorKey, owner, floor, requested, normalize } = args
  const failed = failedWritesByCopy.get(floorKey)
  if (!failed) {
    return floor
  }
  if (owner.kind !== 'worktree') {
    return undefined
  }
  return readDiffCommentsFromHost(owner).then((held) => {
    const floorById = new Map(floor.map((note) => [note.id, note]))
    const requestedById = new Map(requested.map((note) => [note.id, note]))
    const heldIds = new Set(held.map((note) => note.id))
    const base = held.map(normalize).flatMap((note) => {
      if (failed.versions.has(noteVersion(owner, note))) {
        return [note]
      }
      // Another client changed it: the floor is what this copy last knew. An unsaved add still listed here has none.
      const known = floorById.get(note.id) ?? (requestedById.has(note.id) ? note : undefined)
      return known ? [known] : []
    })
    // Why: a base without these would add back what another client deleted; a note changed here since still returns.
    const deletedElsewhere = floor.filter((note) => {
      const shown = requestedById.get(note.id)
      return (
        shown !== undefined &&
        !heldIds.has(note.id) &&
        !failed.removedIds.has(note.id) &&
        noteVersion(owner, shown) === noteVersion(owner, note)
      )
    })
    return [...base, ...deletedElsewhere]
  })
}

export function clearDiffCommentFailureOwner(floorKey: string): void {
  failedWritesByCopy.delete(floorKey)
}

export function recordDiffCommentFailureOwner(args: {
  state: AppState
  floorKey: string
  owner: DiffCommentOwner
  /** The base the failed write went out with; undefined when nothing was sent. */
  sentBase: readonly DiffComment[] | undefined
  sent: readonly DiffComment[]
}): void {
  const { state, floorKey, owner, sentBase, sent } = args
  // Drop entries for copies that have left the store (e.g. host catalog sync without explicit remove).
  for (const [key, entry] of failedWritesByCopy) {
    if (!hasOwnedCopy(state, entry.owner)) {
      failedWritesByCopy.delete(key)
    }
  }
  if (!hasOwnedCopy(state, owner)) {
    failedWritesByCopy.delete(floorKey)
    return
  }
  if (!sentBase) {
    return
  }
  const failed = failedWritesByCopy.get(floorKey) ?? {
    owner,
    versions: new Set<string>(),
    removedIds: new Set<string>()
  }
  const before = new Set(sentBase.map((note) => noteVersion(owner, note)))
  for (const version of sent.map((note) => noteVersion(owner, note))) {
    if (!before.has(version)) {
      failed.versions.add(version)
    }
  }
  const sentIds = new Set(sent.map((note) => note.id))
  for (const { id } of sentBase) {
    if (!sentIds.has(id)) {
      failed.removedIds.add(id)
    }
  }
  failedWritesByCopy.set(floorKey, failed)
}

/** Retires failed-write note tracking for removed worktrees and folder workspaces. */
export function forgetDiffCommentFailureOwners(worktreeIds: Iterable<string>): void {
  const removed = worktreeIds instanceof Set ? worktreeIds : new Set(worktreeIds)
  if (removed.size === 0 || failedWritesByCopy.size === 0) {
    return
  }
  for (const [key, entry] of failedWritesByCopy) {
    if (removed.has(entry.owner.worktreeId)) {
      failedWritesByCopy.delete(key)
    }
  }
}
