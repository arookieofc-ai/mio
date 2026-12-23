import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../../shared/concurrency/abort-signal-reason'
import type { RemoveWorktreeResult } from '../../../../shared/worktree/create-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import {
  releaseStartupRemovalFence,
  type BackgroundWorktreeRemovalJob
} from '../../../workspaces/removal/worktree-background-removal'
import {
  resolveWorktreeRemovalMetadata,
  resolveWorktreeRemovalRepoOwner
} from '../../../workspaces/removal/worktree-removal-repo-owner'
import type { RuntimePreservedBranchCleanup } from '../../repositories/runtime-preserved-branch-cleanup'
import { listWorktreesStrict } from '../../../git/worktrees/catalog/worktree-listing'
import {
  authorizeWindowsCheckout,
  usesNativeWindowsRemoval
} from '../../../git/worktrees/removal/windows-worktree-removal'
import {
  deleteBranchOfUnregisteredWorktree,
  finishUnregisteredWorktreeRemoval,
  removeWorktree
} from '../../../git/worktrees/removal/worktree-removal'
import { areWorktreePathsEqual } from '../../../git/worktrees/catalog/worktree-path-comparison'
import { getLocalProjectWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'
import {
  assertCheckoutNotReplaced,
  assertUnregisteredCheckoutGone,
  isLeftoverStillRemovable,
  isRecordedCheckout,
  differentCheckoutAtPathError,
  assertLeftoverIsRecordedCheckout,
  assertUnregisteredLeftoverRemovable
} from '../../../workspaces/removal/worktree-removal-leftover'
import {
  assertUnregisteredCheckoutMarkerAbsent,
  isCheckoutMissingGitLink
} from '../../../workspaces/removal/worktree-markerless-leftover'
import {
  ORPHANED_WORKTREE_DIRECTORY_MESSAGE,
  assertRegisteredCheckoutUnchanged,
  findRegisteredDeletableWorktree
} from '../../../workspaces/removal/worktree-removal-safety'
import { CLIENT_REMOVAL_HOME } from '../../../workspaces/removal/worktree-removal-home-guard'
import { removeStaleLocalWorktreeRegistration } from '../../../workspaces/removal/local-worktree-removal-recovery'
import { removeLocalWorktreePath } from '../../../workspaces/removal/local-worktree-filesystem'
import type { WorktreeRemovalRecord } from '../../../workspaces/removal/worktree-removal-records'
import {
  cleanupRemovedWorktreePushTarget,
  type RuntimeLocalWorktreeRemovalFinishArgs
} from './runtime-registered-local-worktree-removal'
import { finishRuntimeLocalWorktreeRemoval } from './runtime-local-worktree-removal-finish'

type InterruptedWorktreeRemovalHost = {
  store: RuntimeStore
  acquireWatcherRemoval: (path: string) => Promise<{ finish: (removed: boolean) => Promise<void> }>
  closeWatchers: (path: string) => Promise<void>
  preservedBranchCleanup: Pick<RuntimePreservedBranchCleanup, 'preserveHead' | 'remember'>
  /** A retry's teardown: terminals opened in the folder before the user removed it. */
  stopPtys?: () => Promise<void>
  /** Drops the worktree's host state (metadata, history, caches), as every removal path does. */
  purge: (record: WorktreeRemovalRecord) => void | Promise<void>
  onRemoved: (record: WorktreeRemovalRecord) => void
  publish: (repoId: string) => void
}

/** The background job that finishes one interrupted removal on this host. */
export function interruptedLocalWorktreeRemovalJob(
  record: WorktreeRemovalRecord,
  host: InterruptedWorktreeRemovalHost
): BackgroundWorktreeRemovalJob {
  const resolveRemovedPushTarget = () =>
    resolveWorktreeRemovalMetadata(
      host.store,
      record.repoId,
      record.worktreeId,
      LOCAL_EXECUTION_HOST_ID
    )?.pushTarget
  return {
    run: async (stopSignal) => {
      const removedPushTarget = resolveRemovedPushTarget()
      const result = await finishInterruptedLocalWorktreeRemoval({
        record,
        store: host.store,
        stopSignal,
        removedPushTarget,
        acquireWatcherRemoval: (path) => {
          // Take the gate in the same tick as the loading fence so no spawn can enter between them.
          releaseStartupRemovalFence(record.worktreeId)
          return host.acquireWatcherRemoval(path)
        },
        closeWatchers: host.closeWatchers,
        stopPtys: host.stopPtys,
        preserveBranchHead: (result, fallbackHead) =>
          host.preservedBranchCleanup.preserveHead(result, fallbackHead),
        // remember() clears the cleanup target when no branch was preserved.
        finishRemoval: async (result, _rememberBranch, fallbackHead) => {
          host.preservedBranchCleanup.remember(
            record.worktreeId,
            undefined,
            result,
            fallbackHead,
            removedPushTarget
          )
          await host.purge(record)
        }
      })
      host.onRemoved(record)
      return result
    },
    publish: () => host.publish(record.repoId)
  }
}

type InterruptedLocalWorktreeRemovalArgs = Pick<
  RuntimeLocalWorktreeRemovalFinishArgs,
  'removedPushTarget' | 'closeWatchers' | 'preserveBranchHead' | 'finishRemoval'
> & {
  store: RuntimeStore
  record: WorktreeRemovalRecord
  acquireWatcherRemoval: (path: string) => Promise<{ finish: (removed: boolean) => Promise<void> }>
  stopPtys?: () => Promise<void>
  stopSignal: AbortSignal
}

/** Finish from current Git/disk evidence; native markerless roots permit only empty rmdir. */
async function finishInterruptedLocalWorktreeRemoval(
  args: InterruptedLocalWorktreeRemovalArgs
): Promise<RemoveWorktreeResult> {
  const { record, store } = args
  const repo = localRemovalRepo(store, record.repoId)
  if (!repo) {
    console.warn(`[worktrees] dropping removal of ${record.worktreePath}: its repo is gone`)
    return {}
  }
  const localOptions = getLocalProjectWorktreeGitOptions(store, repo)
  const finishArgs: RuntimeLocalWorktreeRemovalFinishArgs = {
    store,
    removedPushTarget: args.removedPushTarget,
    closeWatchers: args.closeWatchers,
    preserveBranchHead: args.preserveBranchHead,
    finishRemoval: args.finishRemoval,
    repo,
    localOptions,
    force: record.force,
    deleteBranch: record.deleteBranch,
    target: { id: record.worktreeId }
  }
  const optionsWithSignal = { ...localOptions, signal: args.stopSignal }
  const worktrees = await listWorktreesStrict(repo.path, {
    ...optionsWithSignal,
    includeCreatePreparations: true
  })
  throwIfSignalAborted(args.stopSignal)
  const registered = worktrees.some((worktree) =>
    areWorktreePathsEqual(worktree.path, record.worktreePath)
  )
  let deletable = registered
    ? findRegisteredDeletableWorktree(
        repo.path,
        record.worktreePath,
        worktrees,
        CLIENT_REMOVAL_HOME
      )
    : undefined
  if (registered && !deletable) {
    throw new Error(
      `Worktree registration changed during deletion: ${record.worktreePath}. Retry deletion.`
    )
  }
  if (deletable && !isRecordedCheckout(deletable, record)) {
    throw differentCheckoutAtPathError(record.worktreePath)
  }
  const native = usesNativeWindowsRemoval(record.worktreePath, localOptions)
  const checkNotReplaced = () => assertCheckoutNotReplaced(record, localOptions)
  const markerOptions =
    record.gitdir !== undefined ? { expectedMarker: record.gitdir } : { forbidAnyMarker: true }
  // Branch and head match a checkout moved and recreated at this path; only its marker tells them apart.
  if (deletable) {
    await checkNotReplaced()
  }
  const removalOptions = {
    ...localOptions,
    ...markerOptions,
    deleteBranch: false,
    knownRemovedWorktree: {
      branch: record.branch ? `refs/heads/${record.branch}` : '',
      head: record.head
    },
    checkoutDeleteSignal: args.stopSignal
  }
  if (
    !native &&
    deletable &&
    (await waitForPromiseWithSignal(
      isCheckoutMissingGitLink(deletable.path, localOptions),
      args.stopSignal
    ))
  ) {
    throwIfSignalAborted(args.stopSignal)
    // If Git deleted .git first, it cannot remove/validate the checkout; prune registration only and keep all files for the checks below.
    await removeStaleLocalWorktreeRegistration({
      canonicalWorktreePath: deletable.path,
      repoPath: repo.path,
      localWorktreeGitOptions: localOptions,
      registeredWorktree: deletable,
      deleteBranch: false
    })
    deletable = undefined
  }
  // Check before teardown so refused folders retain terminals/watchers.
  const leftover =
    !native && !deletable
      ? await assertUnregisteredLeftoverRemovable(repo.path, record.worktreePath, worktrees)
      : false
  if (!native && !deletable && !leftover) {
    await assertUnregisteredCheckoutMarkerAbsent(record, optionsWithSignal)
  }
  if (leftover) {
    if (!record.force) {
      throw new Error(ORPHANED_WORKTREE_DIRECTORY_MESSAGE)
    }
    await assertLeftoverIsRecordedCheckout(record, localOptions)
  }
  if (native) {
    await authorizeWindowsCheckout(
      repo.path,
      record.worktreePath,
      record.force,
      removalOptions,
      true
    )
  }
  throwIfSignalAborted(args.stopSignal)
  const gate = await args.acquireWatcherRemoval(record.worktreePath)
  try {
    throwIfSignalAborted(args.stopSignal)
    await args.stopPtys?.()
    throwIfSignalAborted(args.stopSignal)
    // Teardown awaited: the folder may have been swapped for another checkout since the first check.
    if (deletable) {
      await checkNotReplaced()
    }
  } catch (error) {
    await gate.finish(false)
    throw error
  }
  if (deletable) {
    const accepted = deletable
    return finishRuntimeLocalWorktreeRemoval(
      finishArgs,
      accepted,
      gate,
      args.stopSignal,
      async () => {
        await assertRegisteredCheckoutUnchanged(repo.path, accepted, optionsWithSignal)
        await checkNotReplaced()
      },
      markerOptions
    )
  }
  let result: RemoveWorktreeResult
  let removed = false
  try {
    if (native) {
      await removeWorktree(repo.path, record.worktreePath, record.force, removalOptions)
    }
    const branch = record.branch ? { name: record.branch, head: record.head } : null
    const branchCleanupOptions = { ...localOptions, deleteBranch: record.deleteBranch }
    if (native) {
      await assertUnregisteredCheckoutGone(record.worktreePath)
      result = await deleteBranchOfUnregisteredWorktree(
        repo.path,
        record.worktreePath,
        branch,
        branchCleanupOptions
      )
    } else {
      const removable = await isLeftoverStillRemovable(
        repo.path,
        record,
        optionsWithSignal,
        leftover
      )
      if (removable) {
        await removeLocalWorktreePath(record.worktreePath, localOptions, args.stopSignal, {
          markerLast: true,
          ...(record.gitdir !== undefined ? { expectedMarker: record.gitdir } : {}),
          requireMarker: true
        })
      }
      result = await finishUnregisteredWorktreeRemoval(
        repo.path,
        record.worktreePath,
        branch,
        // Recheck after teardown awaits in case a checkout with `.git` appeared meanwhile;
        // a non-empty partial-removal folder keeps the branch so a retry can finish it.
        () => assertUnregisteredCheckoutMarkerAbsent(record, optionsWithSignal),
        branchCleanupOptions
      )
    }
    removed = true
  } finally {
    await gate.finish(removed)
  }
  await cleanupRemovedWorktreePushTarget(finishArgs)
  // Awaited like the registered branch: the removal may only be reported
  // after the purge — and the Codex pretrust deletion inside it — landed.
  await args.finishRemoval(result, true, record.head)
  return result
}

export function localRemovalRepo(store: RuntimeStore, repoId: string) {
  const owner = resolveWorktreeRemovalRepoOwner(store, repoId, LOCAL_EXECUTION_HOST_ID)
  return owner.kind === 'resolved' ? owner.repo : undefined
}
