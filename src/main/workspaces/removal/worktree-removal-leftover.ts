import {
  CheckoutIdentityRefusal,
  differentCheckoutAtPathError,
  unregisteredFolderRefusal
} from '../../../shared/worktree/removal/removal'
import { usesNativeWindowsRemoval } from '../../git/worktrees/removal/windows-worktree-removal'
import type { LocalProjectWorktreeGitOptions } from '../execution-host/project-runtime-git-options'
import { lstat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { RemoveWorktreeResult } from '../../../shared/worktree/create-types'
import type { GitWorktreeInfo } from '../../../shared/worktree/types'
import { listWorktreesSharedStrict as listWorktreesStrict } from '../../git/worktrees/catalog/worktree-scan-cache'
import { listWorktreesStrict as listUncachedWorktreesStrict } from '../../git/worktrees/catalog/worktree-listing'
import type { GitWorktreeExecOptions } from '../../git/worktrees/worktree-operation-options'
import {
  getErrorCode,
  normalizeLocalBranchRef
} from '../../git/worktrees/worktree-operation-options'
import type { WorktreeRemovalRecord } from './worktree-removal-records'
import { areWorktreePathsEqual } from '../../git/worktrees/catalog/worktree-path-comparison'
import { CLIENT_REMOVAL_HOME } from './worktree-removal-home-guard'
import {
  failedWorktreeRemovals,
  persistWorktreeRemovalRecords,
  worktreeCheckoutExists
} from './worktree-removal-table'
import type { LocalWorktreeFilesystemOptions } from './local-worktree-filesystem'
import { readCheckoutMarkerState, readCheckoutRootState } from './worktree-removal-gitdir-identity'
import { assertUnregisteredCheckoutMarkerAbsent } from './worktree-markerless-leftover'
import { waitForWorktreeRemovalAcceptance } from './worktree-removal-settlement'
import {
  assertWorktreeDoesNotContainRegisteredWorktree,
  canSafelyRemoveOrphanedWorktreeDirectory,
  isDangerousWorktreeRemovalPath
} from './worktree-removal-safety'

export { CheckoutIdentityRefusal, differentCheckoutAtPathError }

/** Absent folder/marker or a proven orphan marker can identify a leftover; live, non-directory, or foreign replacements cannot. */
export async function isUnregisteredRemovalLeftover(
  repoPath: string,
  worktreePath: string
): Promise<boolean> {
  try {
    const root = await lstat(worktreePath)
    if (!root.isDirectory() || root.isSymbolicLink()) {
      return false
    }
  } catch (error) {
    return getErrorCode(error) === 'ENOENT'
  }
  try {
    await lstat(join(worktreePath, '.git'))
  } catch (error) {
    return getErrorCode(error) === 'ENOENT'
  }
  return canSafelyRemoveOrphanedWorktreeDirectory(worktreePath, repoPath, CLIENT_REMOVAL_HOME)
}

/** A leftover whose `.git` names another admin entry is a different checkout restored at this path. */
export async function assertLeftoverIsRecordedCheckout(
  record: Pick<WorktreeRemovalRecord, 'worktreePath' | 'gitdir'>,
  options: LocalWorktreeFilesystemOptions = {}
): Promise<void> {
  // A record without identity (written before it existed) cannot prove this folder is the one accepted; it stays listed.
  if (!record.gitdir) {
    throw new CheckoutIdentityRefusal(
      `Mio cannot confirm the folder at ${record.worktreePath} is the checkout you deleted, so it left it in place. Remove the folder yourself.`
    )
  }
  const current = await readCheckoutMarkerState(record.worktreePath, options)
  if (current.kind !== 'file' || current.identity !== record.gitdir) {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
}

/** For a checkout Git or Windows may already have stripped of its marker: only a marker naming another checkout refuses. */
export async function assertCheckoutNotReplaced(
  record: Pick<WorktreeRemovalRecord, 'worktreePath' | 'gitdir'>,
  options: LocalWorktreeFilesystemOptions = {}
): Promise<void> {
  const current = await readCheckoutMarkerState(record.worktreePath, options)
  if (current.kind === 'absent') {
    return
  }
  if (!record.gitdir) {
    throw new CheckoutIdentityRefusal(
      `Mio cannot confirm the checkout at ${record.worktreePath} is the one you deleted, so it left it in place. Remove the folder yourself.`
    )
  }
  if (current.kind !== 'file' || current.identity !== record.gitdir) {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
}

export async function registeredRemovalCheckout(
  record: {
    repoPath: string
    worktreePath: string
  },
  options: GitWorktreeExecOptions = {}
): Promise<GitWorktreeInfo | undefined> {
  return (await listWorktreesStrict(record.repoPath, options)).find((worktree) =>
    areWorktreePathsEqual(worktree.path, record.worktreePath)
  )
}

export async function isCheckoutRegistered(
  record: {
    repoPath: string
    worktreePath: string
  },
  options: GitWorktreeExecOptions = {}
): Promise<boolean> {
  return !!(await registeredRemovalCheckout(record, options))
}

/** A still-registered checkout is retryable only when it is the recorded one itself, never a replacement checkout at the same path. */
export async function assertRetryableRegisteredCheckout(
  record: WorktreeRemovalRecord,
  options: GitWorktreeExecOptions = {}
): Promise<void> {
  const registered = await registeredRemovalCheckout(record, options)
  if (!registered) {
    return
  }
  if (!isRecordedCheckout(registered, record)) {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
  await assertCheckoutNotReplaced(record)
  if (!record.gitdir) {
    return
  }
  const hash = record.gitdir.lastIndexOf('#')
  const recordedAdmin = hash > 0 ? record.gitdir.slice(0, hash) : record.gitdir
  const marker = await readCheckoutMarkerState(record.worktreePath, options)
  if (marker.kind === 'absent') {
    await assertUnregisteredCheckoutMarkerAbsent(record, options)
    return
  }
  if (marker.kind !== 'file') {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
  const markerHash = marker.identity.lastIndexOf('#')
  const markerAdmin = markerHash > 0 ? marker.identity.slice(0, markerHash) : marker.identity
  if (
    !areWorktreePathsEqual(
      resolve(record.worktreePath, markerAdmin),
      resolve(record.worktreePath, recordedAdmin)
    )
  ) {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
}

export function isRecordedCheckout(
  worktree: GitWorktreeInfo,
  record: WorktreeRemovalRecord
): boolean {
  return (
    normalizeLocalBranchRef(worktree.branch) === record.branch &&
    (!record.head || worktree.head === record.head)
  )
}

/** Name nested worktrees before asking the user to remove an unregistered folder. */
export async function assertUnregisteredCheckoutGone(
  worktreePath: string,
  registeredWorktrees: readonly Pick<GitWorktreeInfo, 'path'>[] = []
): Promise<void> {
  if (await worktreeCheckoutExists(worktreePath)) {
    assertWorktreeDoesNotContainRegisteredWorktree(worktreePath, registeredWorktrees)
    throw unregisteredFolderRefusal(worktreePath)
  }
}

/** A leftover folder whose `.git` still names this repo's removed worktree entry, so a retry may delete it. */
export async function isProvenOrphanLeftover(
  repoPath: string,
  worktreePath: string
): Promise<boolean> {
  // Recorded (retryable) removals are host-only; WSL deletes never run in the background.
  if (isDangerousWorktreeRemovalPath(worktreePath, repoPath, CLIENT_REMOVAL_HOME)) {
    return false
  }
  // Recursive removal would follow a symlinked root into whatever it points at.
  if (!isRealDirectory(await lstat(worktreePath).catch(() => null))) {
    return false
  }
  return canSafelyRemoveOrphanedWorktreeDirectory(worktreePath, repoPath, CLIENT_REMOVAL_HOME)
}

/** lstat-style entry: a symlink never reads as a directory. */
function isRealDirectory(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') {
    return false
  }
  if ('type' in entry) {
    return entry.type === 'directory'
  }
  return (
    'isDirectory' in entry &&
    typeof entry.isDirectory === 'function' &&
    entry.isDirectory() === true
  )
}

/** Only a proven orphan permits recursive removal. A markerless root goes through empty rmdir. */
export async function assertUnregisteredLeftoverRemovable(
  repoPath: string,
  worktreePath: string,
  registeredWorktrees: readonly Pick<GitWorktreeInfo, 'path'>[]
): Promise<boolean> {
  if (!(await worktreeCheckoutExists(worktreePath))) {
    return false
  }
  assertWorktreeDoesNotContainRegisteredWorktree(worktreePath, registeredWorktrees)
  if (
    isDangerousWorktreeRemovalPath(worktreePath, repoPath, CLIENT_REMOVAL_HOME) ||
    (await readCheckoutRootState(worktreePath)).kind === 'other'
  ) {
    throw unregisteredFolderRefusal(worktreePath)
  }
  if ((await readCheckoutMarkerState(worktreePath)).kind === 'absent') {
    return false
  }
  if (!(await isProvenOrphanLeftover(repoPath, worktreePath))) {
    throw unregisteredFolderRefusal(worktreePath)
  }
  return true
}

/** Teardown may have yielded long enough for a new checkout or a nested creation to appear. */
export async function isLeftoverStillRemovable(
  repoPath: string,
  record: WorktreeRemovalRecord,
  options: GitWorktreeExecOptions,
  previouslyProven: boolean
): Promise<boolean> {
  const current = await listUncachedWorktreesStrict(repoPath, {
    ...options,
    includeCreatePreparations: true
  })
  if (current.some((tree) => areWorktreePathsEqual(tree.path, record.worktreePath))) {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
  const removable = await assertUnregisteredLeftoverRemovable(
    repoPath,
    record.worktreePath,
    current
  )
  if (removable && !previouslyProven) {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
  if (removable) {
    await assertLeftoverIsRecordedCheckout(record, options)
  }
  return removable
}

/** Registered paths use normal deletion; otherwise the folder must be gone or provably this repo's leftover. */
export async function retryFailedRemovalUnlessRegistered(
  worktreeId: string,
  worktreePath: string,
  registeredWorktrees: readonly Pick<GitWorktreeInfo, 'path'>[],
  localOptions: LocalProjectWorktreeGitOptions,
  retry: () => Promise<RemoveWorktreeResult> | undefined
): Promise<boolean> {
  const isRegistered = registeredWorktrees.some((worktree) =>
    areWorktreePathsEqual(worktree.path, worktreePath)
  )
  const failed = failedWorktreeRemovals.get(worktreeId)
  if (isRegistered) {
    // A partial-removal leftover that never finished unregistering stays retryable only while
    // its `.git` link is gone; any marker means the folder is a live or replaced checkout again.
    if (
      !failed ||
      !failed.gitdir ||
      (await readCheckoutMarkerState(worktreePath, localOptions)).kind !== 'absent'
    ) {
      return false
    }
  }
  if (!isRegistered && failed) {
    const native = usesNativeWindowsRemoval(worktreePath, localOptions)
    const leftover =
      !native &&
      (await assertUnregisteredLeftoverRemovable(
        failed.repoPath,
        failed.worktreePath,
        registeredWorktrees
      ))
    try {
      await (native
        ? assertCheckoutNotReplaced(failed, localOptions)
        : leftover && assertLeftoverIsRecordedCheckout(failed, localOptions))
    } catch (error) {
      // The recorded intent no longer describes this folder; the next delete starts fresh instead of looping on the refusal.
      if (failed.gitdir && failedWorktreeRemovals.delete(worktreeId)) {
        void persistWorktreeRemovalRecords()
      }
      throw error
    }
  }
  if (retry() === undefined) {
    return false
  }
  await waitForWorktreeRemovalAcceptance(worktreeId)
  return true
}
