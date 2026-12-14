import { lstat } from 'node:fs/promises'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../shared/concurrency/abort-signal-reason'
import { parseWslPath } from '../../wsl/filesystem/unc-path-access'
import { differentCheckoutAtPathError } from '../../../shared/worktree/removal/removal'
import { describeNonEmptyLeftoverFailure } from '../../filesystem/host-tree-removal-failure'
import { removeHostEmptyDirectory } from '../../filesystem/host-tree-removal'
import { getErrorCode } from '../../git/worktrees/worktree-operation-options'
import type { WorktreeRemovalRecord } from './worktree-removal-records'
import type { LocalWorktreeFilesystemOptions } from './local-worktree-filesystem'
import { readCheckoutMarkerState, readCheckoutRootState } from './worktree-removal-gitdir-identity'

export async function isCheckoutMissingGitLink(
  checkoutPath: string,
  options: LocalWorktreeFilesystemOptions
): Promise<boolean> {
  const root = await readCheckoutRootState(checkoutPath, options)
  return (
    root.kind === 'directory' &&
    (await readCheckoutMarkerState(checkoutPath, options)).kind === 'absent'
  )
}

/** Remove an empty markerless folder if present, verify no `.git` checkout appeared, and refuse non-empty leftovers of a live worktree removal. */
export async function assertUnregisteredCheckoutMarkerAbsent(
  record: Pick<WorktreeRemovalRecord, 'worktreePath' | 'gitdir'>,
  options: LocalWorktreeFilesystemOptions & { signal?: AbortSignal } = {}
): Promise<void> {
  const dirState = await tryRemoveEmptyHostDirectory(record.worktreePath, options)
  if ((await readCheckoutMarkerState(record.worktreePath, options)).kind !== 'absent') {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
  if (record.gitdir && (dirState === 'remains' || dirState === 'not-directory')) {
    throw await describeNonEmptyLeftoverFailure(
      record.worktreePath,
      new Error('ENOTEMPTY'),
      options.signal
    )
  }
}

/** Best-effort empty rmdir of a markerless folder, reporting whether anything still sits at the path. */
export async function tryRemoveEmptyHostDirectory(
  worktreePath: string,
  options: LocalWorktreeFilesystemOptions & { signal?: AbortSignal } = {}
): Promise<'absent' | 'removed' | 'not-directory' | 'remains' | 'skipped'> {
  throwIfSignalAborted(options.signal)
  if (options.wslDistro || parseWslPath(worktreePath)) {
    return 'skipped'
  }
  let entry
  try {
    entry = await waitForPromiseWithSignal(lstat(worktreePath), options.signal)
  } catch (error) {
    const code = getErrorCode(error)
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return 'absent'
    }
    throw error
  }
  // Never touch symlinks or non-directories; rmdir only removes an empty real directory.
  if (!entry.isDirectory() || entry.isSymbolicLink()) {
    return 'not-directory'
  }
  throwIfSignalAborted(options.signal)
  try {
    // Hold the gate through the non-cancellable rmdir even if the caller aborts.
    await removeHostEmptyDirectory(worktreePath)
    return 'removed'
  } catch (error) {
    const code = getErrorCode(error)
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      try {
        const after = await lstat(worktreePath)
        return after.isDirectory() && !after.isSymbolicLink() ? 'remains' : 'not-directory'
      } catch (statError) {
        const statCode = getErrorCode(statError)
        if (statCode === 'ENOENT' || statCode === 'ENOTDIR') {
          return 'absent'
        }
        throw statError
      }
    }
    // Leave any non-empty, replaced, or inaccessible folder untouched on disk; never recursively delete unverified files.
    if (code && ['ENOTEMPTY', 'EEXIST', 'EACCES', 'EPERM', 'EBUSY'].includes(code)) {
      return 'remains'
    }
    throw error
  }
}
