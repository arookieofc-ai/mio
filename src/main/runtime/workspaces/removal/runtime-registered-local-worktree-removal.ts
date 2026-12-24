import { worktreeRemovalLifetime } from '../../../workspaces/removal/worktree-removal-lifetime'
import type { GitPushTarget, GitWorktreeInfo } from '../../../../shared/worktree/types'
import {
  authorizeWindowsCheckout,
  nativeWindowsMarkerMissing,
  usesNativeWindowsRemoval
} from '../../../git/worktrees/removal/windows-worktree-removal'
import type { RemoveWorktreeResult } from '../../../../shared/worktree/create-types'
import type { ArchiveHookOverride } from '../../../../shared/worktree/removal/archive-hook-removal-gate'
import { gateWorktreeRemovalOnArchiveHook } from '../../../workspaces/removal/worktree-archive-hook-gate'
import type { Repo } from '../../../../shared/repository/repo-types'
import { assertWorktreeUnlockedForRemoval } from '../../../../shared/worktree/removal/removal'
import type { LocalProjectWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'
import { assertWorktreeCleanForRemoval } from '../../../git/worktrees/removal/worktree-removal-preflight'
import { listWorktreesStrict } from '../../../git/worktrees/catalog/worktree-listing'
import { localBranchExists } from '../../../git/worktrees/removal/worktree-removal'
import {
  captureAcceptedCheckoutGuard,
  isCheckoutMarkerAbsentForArchiveHook
} from '../../../workspaces/removal/worktree-removal-gitdir-identity'
import { clearFailedWorktreeRemovalRecord } from '../../../workspaces/removal/worktree-removal-table'
import { getWorktreeSharedLinkPaths } from '../../../git/worktrees/content-paths/worktree-shared-directories'
import { runHook, getEffectiveHooks } from '../../../workspace-hooks/hooks'
import { findExistingWorktreeSymlinkPaths } from '../../../git/worktrees/content-paths/worktree-symlink-detection'
import { removeWorktreeLinkedPaths } from '../../../ipc/worktrees/linked-paths/worktree-symlinks'
import { cleanupRemovedWorktreePushTarget } from './runtime-worktree-push-target-cleanup'
export { cleanupRemovedWorktreePushTarget } from './runtime-worktree-push-target-cleanup'
import {
  formatWorktreeRemovalError,
  isOrphanCompatiblePreflightError
} from '../../../ipc/worktrees/paths/worktree-logic'
import {
  assertRegisteredCheckoutUnchanged,
  findRegisteredDeletableWorktree,
  isWorktreePathMissing
} from '../../../workspaces/removal/worktree-removal-safety'
import { CLIENT_REMOVAL_HOME } from '../../../workspaces/removal/worktree-removal-home-guard'
import type { RuntimePreservedBranchCleanup } from '../../repositories/runtime-preserved-branch-cleanup'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { RuntimeWorktreeRemovalTarget } from '../catalog/runtime-worktree-selection'
import {
  removesInBackground,
  startBackgroundWorktreeRemoval,
  waitForPendingWorktreeRemoval,
  waitForWorktreeRemovalAcceptance
} from '../../../workspaces/removal/worktree-background-removal'
import { runSerializedWorktreeRemovalAcceptance } from '../../../workspaces/removal/worktree-removal-acceptance-queue'
import { normalizeLocalBranchRef } from '../../../git/worktrees/worktree-operation-options'
import { finishAlreadyRemovedLocalWorktree } from '../../../workspaces/removal/already-removed-local-worktree'
import { getLocalWorktreePathAccess } from '../../../workspaces/removal/local-worktree-filesystem'
import { finishRuntimeLocalWorktreeRemoval } from './runtime-local-worktree-removal-finish'

/** Runs after the previous same-repo removal was accepted; see runSerializedWorktreeRemovalAcceptance. */
export function removeRuntimeRegisteredLocalWorktree(
  args: Parameters<typeof acceptRuntimeRegisteredLocalWorktreeRemoval>[0]
): Promise<RemoveWorktreeResult & { warning?: string }> {
  return runSerializedWorktreeRemovalAcceptance(
    args.repo.path,
    async (): Promise<RemoveWorktreeResult & { warning?: string }> => {
      // Recheck after queue wait: another client may already have accepted this deletion.
      if (waitForPendingWorktreeRemoval(args.target.id, undefined, args.requestedDeleteBranch)) {
        await waitForWorktreeRemovalAcceptance(args.target.id)
        return { removing: true }
      }
      return acceptRuntimeRegisteredLocalWorktreeRemoval(args)
    }
  )
}

async function acceptRuntimeRegisteredLocalWorktreeRemoval(args: {
  repo: Repo
  target: RuntimeWorktreeRemovalTarget
  registeredWorktree: GitWorktreeInfo
  removedPushTarget: GitPushTarget | undefined
  store: RuntimeStore
  localOptions: LocalProjectWorktreeGitOptions
  hasLocalOptions: boolean
  force: boolean
  runHooks: boolean
  /** Explicit waiver for a FAILED archive hook. Never implied by `force` — see #19334. */
  allowFailedArchiveHook: boolean
  allowUnverifiedPtyStop: boolean
  discardSubmoduleWork: boolean
  deleteBranch: boolean
  /** This removal archives the workspace rather than deleting it. */
  isArchive: boolean
  /** Legacy callers join accepted policy; explicit requests must match it. */
  requestedDeleteBranch?: boolean
  acquireWatcherRemoval: (path: string) => Promise<{ finish: (removed: boolean) => Promise<void> }>
  stopPtys: () => Promise<void>
  /** Runs after every refusal and the teardown, before any checkout file is deleted. */
  beforeCheckoutDelete?: (worktree: GitWorktreeInfo) => Promise<void>
  closeWatchers: (path: string) => Promise<void>
  preserveBranchHead: RuntimePreservedBranchCleanup['preserveHead']
  finishRemoval: (
    result: RemoveWorktreeResult | undefined,
    rememberBranch: boolean,
    // Archive hooks may move the branch; re-read the fallback head afterward.
    fallbackHead: string | undefined
  ) => void | Promise<void>
  /** Fired when Git finished, not on acceptance. */
  onRemoved: () => void
  publish: () => void
}): Promise<RemoveWorktreeResult & { warning?: string }> {
  const { repo, registeredWorktree, localOptions } = args
  const canonicalPath = registeredWorktree.path
  const hooks = getEffectiveHooks(repo)
  let warning: string | undefined
  // Archive refusal precedes refresh, preflights, PTY stop and Git deletion; failure must leave them untouched (#19334).
  let archiveHookOverride: ArchiveHookOverride | undefined
  if (
    hooks?.scripts.archive &&
    args.runHooks &&
    !(await nativeWindowsMarkerMissing(canonicalPath, localOptions)) &&
    !(await isCheckoutMarkerAbsentForArchiveHook(canonicalPath, localOptions))
  ) {
    const result = await runHook(
      'archive',
      canonicalPath,
      repo,
      undefined,
      args.hasLocalOptions ? localOptions : undefined,
      { identity: { worktreeId: args.target.id } }
    )
    archiveHookOverride = gateWorktreeRemovalOnArchiveHook({
      worktreePath: canonicalPath,
      result,
      allowFailure: args.allowFailedArchiveHook
    })
  } else if (hooks?.scripts.archive && !args.runHooks) {
    warning = `mio.yaml archive hook skipped for ${canonicalPath}; pass --run-hooks to run it.`
    console.warn(`[hooks] ${warning}`)
  }

  const refreshedWorktrees = args.hasLocalOptions
    ? await listWorktreesStrict(repo.path, localOptions)
    : await listWorktreesStrict(repo.path)
  const refreshed = findRegisteredDeletableWorktree(
    repo.path,
    canonicalPath,
    refreshedWorktrees,
    CLIENT_REMOVAL_HOME
  )
  const acceptedFields = {
    ...(archiveHookOverride ? { archiveHookOverride } : {}),
    ...(warning ? { warning } : {})
  }
  if (!refreshed) {
    const branch = normalizeLocalBranchRef(registeredWorktree.branch)
    const holderStillRegistered = refreshedWorktrees.some(
      (worktree) =>
        normalizeLocalBranchRef(worktree.branch) === branch &&
        (branch !== '' || worktree.head === registeredWorktree.head)
    )
    const pathAccess = getLocalWorktreePathAccess(localOptions, canonicalPath)
    if (
      holderStillRegistered ||
      !(await isWorktreePathMissing(canonicalPath, pathAccess.statPath))
    ) {
      throw new Error(
        `Worktree registration changed during deletion: ${canonicalPath}. Retry deletion.`
      )
    }
    // The hook removed the checkout; if it also deleted the branch, there is nothing to restore.
    if (args.isArchive && !(await localBranchExists(repo.path, branch, localOptions))) {
      throw new Error(`Branch "${branch}" no longer exists, so this workspace cannot be archived.`)
    }
    const result = await finishAlreadyRemovedLocalWorktree({
      repoId: repo.id,
      repoPath: repo.path,
      worktree: registeredWorktree,
      deleteBranch: args.deleteBranch,
      localOptions,
      acquireWatcherRemoval: args.acquireWatcherRemoval,
      teardown: async () => {
        await args.stopPtys()
        await args.beforeCheckoutDelete?.(registeredWorktree)
      }
    })
    try {
      await cleanupRemovedWorktreePushTarget(args)
    } finally {
      clearFailedWorktreeRemovalRecord(args.target.id)
      await args.finishRemoval(result, true, registeredWorktree.head)
    }
    args.publish()
    return { ...result, ...acceptedFields }
  }
  const checkoutGuard = await captureAcceptedCheckoutGuard(canonicalPath, localOptions)
  try {
    assertWorktreeUnlockedForRemoval(refreshed)
  } catch (error) {
    throw new Error(formatWorktreeRemovalError(error, canonicalPath, args.force))
  }

  const linkedPaths = getWorktreeSharedLinkPaths(repo)
  const ignoredLinkedPaths = args.force
    ? []
    : await findExistingWorktreeSymlinkPaths(canonicalPath, linkedPaths)
  const markerMissing = await nativeWindowsMarkerMissing(canonicalPath, localOptions)
  try {
    if (usesNativeWindowsRemoval(canonicalPath, localOptions)) {
      await authorizeWindowsCheckout(
        repo.path,
        canonicalPath,
        args.force,
        {
          ...localOptions,
          ...checkoutGuard.markerOptions,
          knownRemovedWorktree: refreshed,
          ignoredUntrackedPaths: ignoredLinkedPaths,
          discardSubmoduleWork: args.discardSubmoduleWork === true
        },
        true
      )
    } else if (!markerMissing) {
      await (args.hasLocalOptions
        ? assertWorktreeCleanForRemoval(canonicalPath, args.force, {
            ...localOptions,
            ...(ignoredLinkedPaths.length > 0 ? { ignoredUntrackedPaths: ignoredLinkedPaths } : {}),
            ...(args.discardSubmoduleWork ? { discardSubmoduleWork: true } : {})
          })
        : ignoredLinkedPaths.length > 0 || args.discardSubmoduleWork
          ? assertWorktreeCleanForRemoval(canonicalPath, args.force, {
              ...(ignoredLinkedPaths.length > 0
                ? { ignoredUntrackedPaths: ignoredLinkedPaths }
                : {}),
              ...(args.discardSubmoduleWork ? { discardSubmoduleWork: true } : {})
            })
          : assertWorktreeCleanForRemoval(canonicalPath, args.force))
    }
  } catch (error) {
    if (!isOrphanCompatiblePreflightError(error)) {
      throw new Error(formatWorktreeRemovalError(error, canonicalPath, args.force))
    }
  }

  const background = removesInBackground(canonicalPath, localOptions)
  const prepare = async (): Promise<RemoveWorktreeResult> => {
    const gate = await args.acquireWatcherRemoval(canonicalPath)
    let accepted = false
    try {
      await args.stopPtys()
      await checkoutGuard.verify()
      await args.beforeCheckoutDelete?.(refreshed)
      if (!markerMissing && linkedPaths.length > 0) {
        await removeWorktreeLinkedPaths(canonicalPath, linkedPaths)
      }
      accepted = true
    } finally {
      if (!accepted) {
        await gate.finish(false)
      }
    }
    const runFinish = (stopSignal?: AbortSignal) =>
      finishRuntimeLocalWorktreeRemoval(
        args,
        refreshed,
        gate,
        stopSignal,
        async () => {
          await assertRegisteredCheckoutUnchanged(repo.path, refreshed, {
            ...localOptions,
            ...(stopSignal ? { signal: stopSignal } : {})
          })
          await checkoutGuard.verify()
        },
        checkoutGuard.markerOptions
      )
    if (!background) {
      const result = await runFinish()
      args.publish()
      // Keep the removal's own warning (a detached HEAD's recovery command) beside an archive-skip one.
      const archiveWarning = [acceptedFields.warning, result.warning].filter(Boolean).join(' ')
      return {
        ...result,
        ...acceptedFields,
        ...(archiveWarning ? { warning: archiveWarning } : {})
      }
    }
    // After all refusals, detach slow Git deletion so request timeout cannot cancel it; clients follow the removing marker.
    void startBackgroundWorktreeRemoval({
      removal: {
        worktreeId: args.target.id,
        repoId: repo.id,
        repoPath: repo.path,
        worktree: refreshed,
        ...(checkoutGuard.gitdir !== undefined ? { gitdir: checkoutGuard.gitdir } : {}),
        deleteBranch: args.deleteBranch,
        force: args.force
      },
      run: async (stopSignal) => {
        const result = await runFinish(stopSignal)
        args.onRemoved()
        return result
      },
      publish: () => args.publish(),
      admissionFailed: () => gate.finish(false)
    })
    await waitForWorktreeRemovalAcceptance(args.target.id)
    return { removing: true, ...acceptedFields }
  }
  return background ? worktreeRemovalLifetime.withPreparation(prepare) : prepare()
}

export type RuntimeLocalWorktreeRemovalFinishArgs = Pick<
  Parameters<typeof acceptRuntimeRegisteredLocalWorktreeRemoval>[0],
  | 'repo'
  | 'removedPushTarget'
  | 'store'
  | 'localOptions'
  | 'force'
  | 'discardSubmoduleWork'
  | 'deleteBranch'
  | 'closeWatchers'
  | 'preserveBranchHead'
  | 'finishRemoval'
> & { target: { id: string } }
