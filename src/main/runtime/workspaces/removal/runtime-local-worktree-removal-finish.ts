import type { RemoveWorktreeResult } from '../../../../shared/worktree/create-types'
import { CheckoutIdentityRefusal } from '../../../../shared/worktree/removal/removal'
import type { GitWorktreeInfo } from '../../../../shared/worktree/types'
import { assertLinkedWorktreeSubmoduleStorePreserved } from '../../../git/worktrees/removal/prunable-worktree-registration-removal'
import { assertWorktreeCleanForRemoval } from '../../../git/worktrees/removal/worktree-removal-preflight'
import { captureAcceptedCheckoutGuard } from '../../../workspaces/removal/worktree-removal-gitdir-identity'
import { removeWorktree } from '../../../git/worktrees/removal/worktree-removal'
import { pruneGitWorktrees } from '../../../git/worktrees/removal/worktree-prune-guard'
import { usesNativeWindowsRemoval } from '../../../git/worktrees/removal/windows-worktree-removal'
import { runWorktreeChangeInvalidators } from '../../../ipc/worktrees/listing/worktree-change-invalidators'
import {
  formatWorktreeRemovalError,
  isOrphanedWorktreeError
} from '../../../ipc/worktrees/paths/worktree-logic'
import { cleanupLocalOrphanedWorktreeDirectory } from '../../../workspaces/removal/local-orphaned-worktree-cleanup'
import { recoverPartialLocalWorktreeRemoval } from '../../../workspaces/removal/local-worktree-removal-recovery'
import { clearFailedWorktreeRemovalRecord } from '../../../workspaces/removal/worktree-removal-table'
import type { RuntimeLocalWorktreeRemovalFinishArgs } from './runtime-registered-local-worktree-removal'
import { cleanupRemovedWorktreePushTarget } from './runtime-worktree-push-target-cleanup'

/** A terminal or watcher may have written new submodule work since the first preflight. */
export async function assertRemovalSubmodulesSafe(
  args: RuntimeLocalWorktreeRemovalFinishArgs,
  worktreePath: string,
  signal?: AbortSignal
): Promise<void> {
  if (args.force && args.discardSubmoduleWork) {
    return
  }
  const options = { ...args.localOptions, ...(signal ? { signal } : {}) }
  const { markerOptions } = await captureAcceptedCheckoutGuard(worktreePath, options)
  if (markerOptions.forbidAnyMarker) {
    await assertLinkedWorktreeSubmoduleStorePreserved(args.repo.path, worktreePath, args, options)
  } else if (args.force) {
    await assertWorktreeCleanForRemoval(worktreePath, true, options)
  }
}

/** Git's delete and everything after it; the refusals and teardown before it already ran. */
export async function finishRuntimeLocalWorktreeRemoval(
  args: RuntimeLocalWorktreeRemovalFinishArgs,
  refreshed: GitWorktreeInfo,
  gate: { finish: (removed: boolean) => Promise<void> },
  checkoutDeleteSignal?: AbortSignal,
  beforeCheckoutDelete?: () => Promise<void>,
  markerOptions: { expectedMarker?: string; forbidAnyMarker?: boolean } = {}
): Promise<RemoveWorktreeResult> {
  const { repo, localOptions } = args
  const canonicalPath = refreshed.path
  const hasInlineGuard =
    markerOptions.expectedMarker !== undefined || markerOptions.forbidAnyMarker === true
  let removalResult: RemoveWorktreeResult | undefined
  let completed = false
  try {
    try {
      removalResult = args.preserveBranchHead(
        await removeWorktree(repo.path, canonicalPath, args.force, {
          ...(!args.deleteBranch ? { deleteBranch: args.deleteBranch } : {}),
          knownRemovedWorktree: refreshed,
          ...localOptions,
          ...markerOptions,
          ...(checkoutDeleteSignal ? { checkoutDeleteSignal } : {}),
          beforeCheckoutDelete: async () => {
            await assertRemovalSubmodulesSafe(args, canonicalPath, checkoutDeleteSignal)
            await beforeCheckoutDelete?.()
          }
        }),
        refreshed.head
      )
    } catch (error) {
      // A refused identity check deleted nothing; recovery must not delete someone else's folder.
      if (
        error instanceof CheckoutIdentityRefusal ||
        usesNativeWindowsRemoval(canonicalPath, localOptions)
      ) {
        throw error
      }
      const recovered = await recoverPartialLocalWorktreeRemoval({
        error,
        force: args.force,
        canonicalWorktreePath: canonicalPath,
        repoPath: repo.path,
        localWorktreeGitOptions: localOptions,
        registeredWorktree: refreshed,
        deleteBranch: args.deleteBranch,
        closeWatcher: args.closeWatchers,
        signal: checkoutDeleteSignal,
        ...markerOptions,
        ...(!hasInlineGuard && beforeCheckoutDelete
          ? { beforeLeftoverDelete: beforeCheckoutDelete }
          : {})
      })
      if (recovered) {
        removalResult = recovered
        completed = true
      } else if (isOrphanedWorktreeError(error)) {
        await beforeCheckoutDelete?.()
        await cleanupLocalOrphanedWorktreeDirectory(
          repo.path,
          canonicalPath,
          localOptions,
          args.closeWatchers,
          checkoutDeleteSignal,
          markerOptions
        )
        await pruneGitWorktrees({ cwd: repo.path, ...localOptions }).catch(() => {})
        await cleanupRemovedWorktreePushTarget(args)
        await args.finishRemoval(undefined, false, refreshed.head)
        completed = true
        return {}
      } else {
        throw new Error(formatWorktreeRemovalError(error, canonicalPath, args.force))
      }
    }
    // Removal overtakes earlier scans; invalidate their catalogs.
    runWorktreeChangeInvalidators(repo.id)
    completed = true
    try {
      await cleanupRemovedWorktreePushTarget(args)
    } finally {
      // Awaited so the removal result lands only after the host-state purge (and
      // the Codex pretrust deletion inside it) has finished.
      clearFailedWorktreeRemovalRecord(args.target.id)
      await args.finishRemoval(removalResult, true, refreshed.head)
    }
    return removalResult ?? {}
  } finally {
    await gate.finish(completed)
  }
}
