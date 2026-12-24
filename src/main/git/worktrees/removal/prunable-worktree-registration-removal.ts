import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import { isMissingGitAdminEntry } from '../../../../shared/git/metadata/git-common-directory'
import {
  CheckoutIdentityRefusal,
  differentCheckoutAtPathError,
  isLockedWorktreeRemovalError,
  isSubmoduleWorktreeRemovalRefusal,
  SUBMODULE_REMOVAL_REFUSAL
} from '../../../../shared/worktree/removal/removal'
import { readCheckoutMarkerState } from '../../../workspaces/removal/worktree-removal-gitdir-identity'
import { tryRemoveEmptyHostDirectory } from '../../../workspaces/removal/worktree-markerless-leftover'
import type { GitWorktreeExecOptions } from '../worktree-operation-options'
import {
  assertWorktreeAdminHasNoSubmodules,
  assertWorktreeAdminUnlocked,
  resolveLinkedWorktreeAdminDir,
  stageAndDisposeLinkedWorktreeAdminDir,
  verifyRegistrationRemovedFromGit
} from './missing-worktree-registration-removal'

/** Malformed worktree registrations ending in `.git` must keep their repair/prune refusal. */
export function isGitFileWorktreePath(worktreePath: string): boolean {
  return worktreePath.split(/[\\/]/).at(-1) === '.git'
}

/** True when the linked worktree's admin directory stores initialized submodule repositories. */
export async function hasLinkedWorktreeSubmoduleStore(
  repoPath: string,
  worktreePath: string,
  options: GitWorktreeExecOptions = {}
): Promise<boolean> {
  if (isGitFileWorktreePath(worktreePath)) {
    return false
  }
  const { adminDir } = await resolveLinkedWorktreeAdminDir(repoPath, worktreePath, options)
  if (!adminDir) {
    return false
  }
  try {
    await waitForPromiseWithSignal(lstat(join(adminDir, 'modules')), options.signal)
    return true
  } catch (error) {
    if (isMissingGitAdminEntry(error)) {
      return false
    }
    throw error
  }
}

/** Only an explicit confirmation on a forced removal may drop a linked checkout's admin submodule store. */
export async function assertLinkedWorktreeSubmoduleStorePreserved(
  repoPath: string,
  worktreePath: string,
  waiver: { force?: boolean; discardSubmoduleWork?: boolean } = {},
  options: GitWorktreeExecOptions = {}
): Promise<void> {
  if (waiver.force && waiver.discardSubmoduleWork) {
    return
  }
  if (await hasLinkedWorktreeSubmoduleStore(repoPath, worktreePath, options)) {
    throw new Error(SUBMODULE_REMOVAL_REFUSAL)
  }
}

export type PrunableWorktreeRemovalOutcome = 'removed' | 'unregistered' | 'has-marker'

/**
 * Unregisters one dead worktree whose `.git` link is gone so `git worktree remove` cannot validate it.
 * Removes an empty directory via `rmdir`, leaves any non-empty/unverified folder untouched on disk,
 * preserves submodule stores unless forced, and atomically removes only this worktree's admin directory.
 */
export async function removePrunableWorktreeRegistration(
  repoPath: string,
  worktreePath: string,
  options: GitWorktreeExecOptions & { force?: boolean } = {}
): Promise<PrunableWorktreeRemovalOutcome> {
  if (isGitFileWorktreePath(worktreePath)) {
    return 'has-marker'
  }
  const { adminDir, adminOptions } = await resolveLinkedWorktreeAdminDir(
    repoPath,
    worktreePath,
    options
  )
  if (!adminDir) {
    return 'unregistered'
  }
  await assertWorktreeAdminUnlocked(adminDir, options.signal)
  await assertWorktreeAdminHasNoSubmodules(adminDir, options.force === true, options.signal)
  const markerBefore = await waitForPromiseWithSignal(
    readCheckoutMarkerState(worktreePath, options),
    options.signal
  )
  if (markerBefore.kind !== 'absent') {
    return 'has-marker'
  }

  await tryRemoveEmptyHostDirectory(worktreePath, options)

  const assertMarkerStillAbsent = async (): Promise<void> => {
    const markerAfter = await waitForPromiseWithSignal(
      readCheckoutMarkerState(worktreePath, options),
      options.signal
    )
    if (markerAfter.kind !== 'absent') {
      throw new Error(`Worktree path appeared during deletion: ${worktreePath}. Retry deletion.`)
    }
  }
  await stageAndDisposeLinkedWorktreeAdminDir({
    repoPath,
    worktreePath,
    adminDir,
    adminOptions,
    options,
    force: options.force === true,
    verifyPathMissing: assertMarkerStillAbsent,
    verifyAfterStage: assertMarkerStillAbsent
  })
  await verifyRegistrationRemovedFromGit(repoPath, worktreePath, options)
  return 'removed'
}

export function combineRemovalSignals(
  first?: AbortSignal,
  second?: AbortSignal
): AbortSignal | undefined {
  if (first && second && first !== second) {
    return AbortSignal.any([first, second])
  }
  return second ?? first
}

/** Markerless admissions preserve non-empty folders, but still refuse if a live checkout appeared meanwhile. */
export async function assertMarkerlessAdmissionUnreplaced(
  worktreePath: string,
  options: GitWorktreeExecOptions
): Promise<void> {
  if ((await readCheckoutMarkerState(worktreePath, options)).kind !== 'absent') {
    throw differentCheckoutAtPathError(worktreePath)
  }
}

function shouldRethrowFallbackError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted || error instanceof CheckoutIdentityRefusal) {
    return true
  }
  const message = error instanceof Error ? error.message : String(error)
  return isLockedWorktreeRemovalError(message) || isSubmoduleWorktreeRemovalRefusal(message)
}

export async function removeMarkerlessWorktreeDirectly(
  repoPath: string,
  targetPath: string,
  options: GitWorktreeExecOptions & { force?: boolean }
): Promise<void> {
  const outcome = await removePrunableWorktreeRegistration(repoPath, targetPath, options)
  if (outcome === 'has-marker') {
    throw differentCheckoutAtPathError(targetPath)
  }
  if (outcome === 'unregistered') {
    await tryRemoveEmptyHostDirectory(targetPath, options)
  }
}

export async function tryRecoverMissingGitLinkRemovalError(args: {
  repoPath: string
  targetPath: string
  options: GitWorktreeExecOptions & { force?: boolean }
  beforeCheckoutDelete?: () => Promise<void>
}): Promise<boolean> {
  const { repoPath, targetPath, options, beforeCheckoutDelete } = args
  if (options.signal?.aborted || isGitFileWorktreePath(targetPath)) {
    return false
  }
  try {
    if ((await readCheckoutMarkerState(targetPath, options)).kind === 'absent') {
      await beforeCheckoutDelete?.()
      const outcome = await removePrunableWorktreeRegistration(repoPath, targetPath, options)
      if (outcome === 'removed') {
        return true
      }
      if (outcome === 'has-marker') {
        throw differentCheckoutAtPathError(targetPath)
      }
    }
  } catch (fallbackError) {
    if (shouldRethrowFallbackError(fallbackError, options.signal)) {
      throw fallbackError
    }
    console.warn(
      `[git] dead worktree registration fallback failed for ${targetPath}`,
      fallbackError
    )
  }
  return false
}
