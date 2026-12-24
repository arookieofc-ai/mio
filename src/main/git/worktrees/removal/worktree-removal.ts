import { lstat } from 'node:fs/promises'
import { gitEnvWithoutYesNoPrompt } from '../../command-runner/git-environment/git-no-prompt-env'
import { pruneGitWorktrees } from './worktree-prune-guard'
import type { RemoveWorktreeResult } from '../../../../shared/worktree/create-types'
import {
  assertWorktreeUnlockedForRemoval,
  isSubmoduleWorktreeRemovalRefusal
} from '../../../../shared/worktree/removal/removal'
import { readGitCommandFailureText } from '../../../../shared/git/commands/git-command-failure-text'
import { recheckSubmoduleCheckoutBeforeForce } from './worktree-removal-preflight'
import { windowsLongPathGitArgs } from '../../../../shared/git/compatibility/windows-long-path-git-args'
import { enrichGitRemovalBusyError } from '../../../filesystem/host-tree-removal-failure'
import { removeUnregisteredHostCheckout } from '../../../filesystem/host-tree-removal'
import { withSpan } from '../../../observability/tracer'
import { parseWslPath } from '../../../wsl/filesystem/unc-path-access'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { runWithGitReadCacheInvalidation } from '../../source-control/git-read-cache-invalidation'
import { deleteBranchAfterWorktreeRemoval, localBranchExists } from './worktree-branch-removal'
import {
  preserveDetachedHeadAfterWorktreeRemoval,
  readDetachedHeadBeforeRemoval
} from './detached-worktree-head-preservation'
import { invalidateWslLinkedWorktreeGitRouting } from '../../command-runner/host-routing/wsl-linked-worktree-git-routing'

import {
  type RemoveWorktreeOptions,
  getErrorCode,
  gitExecOptions,
  normalizeLocalBranchRef
} from '../worktree-operation-options'
import { areWorktreePathsEqual } from '../catalog/worktree-path-comparison'
import { withRepoRefMaintenancePaused } from '../../refs/maintenance/local-repo-ref-maintenance'
import { bumpWorktreeScanGeneration, listWorktrees } from '../catalog/worktree-scan-cache'
import { invalidateSparseCheckoutState } from '../sparse-checkout/worktree-sparse-checkout-cache'
import { runUnderWorktreeDeleteLimit } from './worktree-delete-limit'
import { removeWindowsCheckout, usesNativeWindowsRemoval } from './windows-worktree-removal'
import { listWorktreesStrict } from '../catalog/worktree-listing'
import { isWorktreePathMissing } from '../../../workspaces/removal/worktree-removal-safety'
import { readCheckoutRootState } from '../../../workspaces/removal/worktree-removal-gitdir-identity'
import { runKeyedSerializedOperation } from '../../../../shared/concurrency/keyed-serialized-operations'
import { removeMissingWorktreeRegistration } from './missing-worktree-registration-removal'
import {
  assertMarkerlessAdmissionUnreplaced,
  combineRemovalSignals,
  isGitFileWorktreePath,
  removeMarkerlessWorktreeDirectly,
  removePrunableWorktreeRegistration,
  tryRecoverMissingGitLinkRemovalError
} from './prunable-worktree-registration-removal'

export { localBranchExists, removeMissingWorktreeRegistration, removePrunableWorktreeRegistration }

const branchCleanupQueueByRepo = new Map<string, Promise<void>>()

export async function removeWorktree(
  repoPath: string,
  worktreePath: string,
  force = false,
  // Reserve forceBranchDelete for failed-creation rollback so user deletes preserve unmerged commits.
  options: RemoveWorktreeOptions = {}
): Promise<RemoveWorktreeResult> {
  const writers: Promise<void>[] = []
  options = withObservedChildWriters(removalWorkerOptions(options), writers)
  let removeError: unknown
  try {
    // Wait out ref packing before deleting branches; concurrent pruning can finish safely.
    const result = await withRepoRefMaintenancePaused('worktree-remove', () =>
      runWithGitReadCacheInvalidation(() =>
        performRemoveWorktree(repoPath, worktreePath, force, options)
      )
    )
    // Markerless admissions preserve non-empty folders, but still refuse if a live checkout appeared meanwhile.
    if (options.forbidAnyMarker) {
      await assertMarkerlessAdmissionUnreplaced(worktreePath, options)
    }
    return result
  } catch (error) {
    removeError = error
  } finally {
    await Promise.all(writers)
    invalidateWslLinkedWorktreeGitRouting(worktreePath)
    invalidateSparseCheckoutState(repoPath, worktreePath)
    bumpWorktreeScanGeneration(repoPath)
  }
  const signal = combineRemovalSignals(options.signal, options.checkoutDeleteSignal)
  throw await enrichGitRemovalBusyError(worktreePath, removeError, { ...options, signal })
}

async function performRemoveWorktree(
  repoPath: string,
  worktreePath: string,
  force = false,
  options: RemoveWorktreeOptions = {}
): Promise<RemoveWorktreeResult> {
  const removedWorktree =
    options.knownRemovedWorktree !== undefined
      ? options.knownRemovedWorktree
      : ((await listWorktrees(repoPath, options)).find((worktree) =>
          areWorktreePathsEqual(worktree.path, worktreePath)
        ) ?? null)
  const branchName = normalizeLocalBranchRef(removedWorktree?.branch ?? '')
  const branchHead = removedWorktree?.head ?? ''
  // Failed-creation rollback (forceBranchDelete) discards its checkout; user deletes keep detached commits.
  let detached = { head: branchName || options.forceBranchDelete ? '' : branchHead }

  // Enforce locks even for callers that bypass IPC/runtime preflight.
  assertWorktreeUnlockedForRemoval(removedWorktree ?? undefined)

  // Avoid default deadlines during large deletes; preserve Windows long-path support used at creation.
  const longPathArgs = windowsLongPathGitArgs(repoPath)
  const finalizationOptions = {
    ...gitExecOptions(repoPath, options),
    ...gitEnvWithoutYesNoPrompt(),
    admissionExempt: true as const
  }
  const execOptions = {
    ...finalizationOptions,
    ...(options.checkoutDeleteSignal ? { signal: options.checkoutDeleteSignal } : {})
  }
  const remove = (forced: boolean) =>
    gitExecFileAsync(
      [...longPathArgs, 'worktree', 'remove', ...(forced ? ['--force'] : []), '--', worktreePath],
      execOptions
    )
  const targetPath =
    removedWorktree && 'path' in removedWorktree && typeof removedWorktree.path === 'string'
      ? removedWorktree.path
      : worktreePath
  const combinedSignal = combineRemovalSignals(options.signal, options.checkoutDeleteSignal)
  const cleanupOptions = {
    ...options,
    force,
    ...(combinedSignal ? { signal: combinedSignal } : {})
  }

  await runUnderWorktreeDeleteLimit(async () => {
    // Inside the slot: a checkout swapped in while this request queued must still be refused.
    await options.beforeCheckoutDelete?.()
    // Markerless admissions never invoke Git or native recursive deletion so a restored checkout cannot be deleted.
    if (options.forbidAnyMarker && !isGitFileWorktreePath(targetPath)) {
      await removeMarkerlessWorktreeDirectly(repoPath, targetPath, cleanupOptions)
      return
    }
    detached = await readDetachedHeadBeforeRemoval(worktreePath, detached.head, options)
    // The re-read HEAD is a fresh verification of this checkout; the stale listing head would trip the Windows swap guard.
    const verifiedRemovedWorktree =
      removedWorktree && detached.head && removedWorktree.head !== detached.head
        ? { ...removedWorktree, head: detached.head }
        : removedWorktree
    if (usesNativeWindowsRemoval(worktreePath, options)) {
      await removeWindowsCheckout(repoPath, worktreePath, force, {
        ...options,
        knownRemovedWorktree: verifiedRemovedWorktree
      })
      // Release only this administrative entry, and never override a newly acquired Git lock.
      if (
        (await listWorktreesStrict(repoPath, options)).some((row) =>
          areWorktreePathsEqual(row.path, worktreePath)
        )
      ) {
        if (!(await isWorktreePathMissing(worktreePath))) {
          throw new Error(
            `Worktree path appeared during deletion: ${worktreePath}. Retry deletion.`
          )
        }
        await gitExecFileAsync(
          [...longPathArgs, 'worktree', 'remove', '--force', '--', worktreePath],
          finalizationOptions
        )
      }
    } else {
      const root =
        options.wslDistro || parseWslPath(worktreePath)
          ? undefined
          : await readCheckoutRootState(worktreePath)
      try {
        await remove(force)
      } catch (error) {
        if (
          !force &&
          isSubmoduleWorktreeRemovalRefusal(readGitCommandFailureText(error)) &&
          (await recheckSubmoduleCheckoutBeforeForce(targetPath, cleanupOptions))
        ) {
          await options.beforeCheckoutDelete?.()
          await remove(true)
        } else if (
          await tryRecoverMissingGitLinkRemovalError({
            repoPath,
            targetPath,
            options: cleanupOptions,
            beforeCheckoutDelete: options.beforeCheckoutDelete
          })
        ) {
          return
        } else {
          throw error
        }
      }
      await removeCheckoutLeftByGit(
        worktreePath,
        options,
        root?.kind === 'directory' ? root.identity : undefined
      )
    }
  })

  if (!branchName) {
    return detached.head
      ? runKeyedSerializedOperation(branchCleanupQueueByRepo, repoPath, () =>
          withSpan('worktree.remove.detached_head_preserve', () =>
            preserveDetachedHeadAfterWorktreeRemoval(repoPath, worktreePath, detached, options)
          )
        )
      : { branchDeleted: false, branchDeleteOutcome: 'detached' }
  }
  if (options.deleteBranch === false) {
    return { branchDeleted: false, branchDeleteOutcome: 'skipped' }
  }

  return deleteBranchOfRemovedWorktree(repoPath, branchName, branchHead, options)
}

function deleteBranchOfRemovedWorktree(
  repoPath: string,
  branchName: string,
  branchHead: string,
  options: RemoveWorktreeOptions
): Promise<RemoveWorktreeResult> {
  // Time network-capable branch cleanup separately and serialize per repo to avoid ref-lock races.
  return runKeyedSerializedOperation(branchCleanupQueueByRepo, repoPath, () =>
    withSpan('worktree.remove.branch_delete', () =>
      deleteBranchAfterWorktreeRemoval(repoPath, branchName, branchHead, options)
    )
  )
}

/** Prune stale registration and clean up the branch only after the caller verifies the checkout is gone. */
export async function finishUnregisteredWorktreeRemoval(
  repoPath: string,
  worktreePath: string,
  branch: { name: string; head: string } | null,
  assertCheckoutGone: () => Promise<void>,
  options: RemoveWorktreeOptions = {}
): Promise<RemoveWorktreeResult> {
  const writers: Promise<void>[] = []
  options = withObservedChildWriters(removalWorkerOptions(options), writers)
  try {
    await assertCheckoutGone()
    await pruneGitWorktrees(gitExecOptions(repoPath, options)).catch((error: unknown) =>
      console.warn(`[git] worktree prune failed in ${repoPath}`, error)
    )
    return await deleteBranchOfUnregisteredWorktree(repoPath, worktreePath, branch, options)
  } finally {
    await Promise.all(writers)
  }
}

/** Clean up an unregistered checkout's branch using normal preservation rules, without deleting files. */
export async function deleteBranchOfUnregisteredWorktree(
  repoPath: string,
  worktreePath: string,
  branch: { name: string; head: string } | null,
  options: RemoveWorktreeOptions = {}
): Promise<RemoveWorktreeResult> {
  const writers: Promise<void>[] = []
  options = withObservedChildWriters(removalWorkerOptions(options), writers)
  try {
    if (!branch?.name) {
      return { branchDeleted: false, branchDeleteOutcome: 'detached' }
    }
    if (options.deleteBranch === false) {
      return { branchDeleted: false, branchDeleteOutcome: 'skipped' }
    }
    if (!(await localBranchExists(repoPath, branch.name, options))) {
      return { branchDeleted: false, branchDeleteOutcome: 'not-found' }
    }
    return await withRepoRefMaintenancePaused('worktree-remove', () =>
      deleteBranchOfRemovedWorktree(repoPath, branch.name, branch.head, options)
    )
  } finally {
    await Promise.all(writers)
    invalidateSparseCheckoutState(repoPath, worktreePath)
    bumpWorktreeScanGeneration(repoPath)
  }
}

function withObservedChildWriters(
  options: RemoveWorktreeOptions,
  writers: Promise<void>[]
): RemoveWorktreeOptions {
  const observe = options.observeChildTermination
  return {
    ...options,
    observeChildTermination: (terminated, writes) => {
      observe?.(terminated, writes)
      if (writes) {
        writers.push(terminated)
      }
    }
  }
}

function removalWorkerOptions(options: RemoveWorktreeOptions): RemoveWorktreeOptions {
  // uv_spawn can block even for async Git; keep native process creation off Electron's UI loop.
  return process.platform === 'darwin' ? { ...options, spawnOnWorkerThread: true } : options
}

// Git can exit 0 leaving the emptied checkout directory; finish that accepted delete.
async function removeCheckoutLeftByGit(
  worktreePath: string,
  options: RemoveWorktreeOptions,
  expectedRoot?: string
): Promise<void> {
  // WSL-owned checkouts must be removed inside the distro.
  if (options.wslDistro || parseWslPath(worktreePath)) {
    return
  }
  try {
    await lstat(worktreePath)
  } catch (error) {
    if (getErrorCode(error) === 'ENOENT') {
      return
    }
    throw error
  }
  // Git removed the accepted checkout; a different root inode means a recreated folder, while the same inode is a leftover.
  // Defer process inspection until after the deletion slot releases via enrichGitRemovalBusyError.
  await removeUnregisteredHostCheckout(worktreePath, options.checkoutDeleteSignal, {
    forbidAnyMarker: true,
    requireMarker: true,
    identifyBlockingProcesses: false,
    ...(expectedRoot ? { expectedRoot } : {})
  })
}
