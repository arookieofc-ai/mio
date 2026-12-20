import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { wslDistroForCommand } from '../../../../shared/file-access/wsl-paths'
import { windowsLongPathGitArgs } from '../../../../shared/git/compatibility/windows-long-path-git-args'
import { checkoutWorkersGitArgs } from './checkout-workers-git-args'
import type { AddWorktreeOptions } from '../worktree-operation-options'
import { gitExecOptions, resolveWorktreeAddTimeoutMs } from '../worktree-operation-options'
import {
  configurePushAutoSetupRemote,
  persistWorktreeCreationBase,
  resolveWorktreeAddBaseContext,
  trackSameNameRemoteBase
} from './worktree-add'
import { bumpWorktreeScanGeneration as notifyPreparedWorktreeMutation } from '../catalog/worktree-scan-cache'
import type { WorktreePreparationOperation } from './worktree-preparation-operation'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { supportsGitHookRun } from './git-hook-run-support'
import { hasBranchConditionalConfigInclude } from './worktree-branch-config-include'
import { attachPreparedBranch } from './worktree-preparation-branch-attach'
import { runWithGitReadCacheInvalidation } from '../../source-control/git-read-cache-invalidation'
import { invalidateWslLinkedWorktreeGitRouting } from '../../command-runner/host-routing/wsl-linked-worktree-git-routing'
import { unlinkPreparationOwnershipMarker } from './worktree-preparation-ownership-marker'
import {
  unlockWorktreePreparationAtPath,
  verifyWorktreePreparationLock,
  verifyWorktreePreparationLockAtPath
} from './worktree-preparation-lock'
import { resolveWorktreeBaseCommitOid } from './worktree-base-ref-probe'
import type { FinalizedPreparedWorktree } from './worktree-create-preparation'

const HEX_OID_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/

/** Expected miss: the target branch may load Git config the detached checkout was not built with. */
export class PreparedCheckoutBranchConfigError extends Error {
  constructor() {
    super('Git checkout configuration may differ on the target branch.')
  }
}

async function readDetachedPreparedHeadOid(
  preparedPath: string,
  lockPath: string,
  options: AddWorktreeOptions
): Promise<string> {
  if (!wslDistroForCommand(preparedPath, options.wslDistro)) {
    try {
      const rawHead = (await readFile(join(dirname(lockPath), 'HEAD'), 'utf8')).trim()
      if (HEX_OID_PATTERN.test(rawHead)) {
        return rawHead
      }
    } catch {
      // Fall back to Git if the metadata file cannot be read directly.
    }
  }
  const { stdout } = await gitExecFileAsync(
    ['rev-parse', '--verify', 'HEAD'],
    gitExecOptions(preparedPath, options)
  )
  return stdout.trim()
}

export async function performPreparedWorktreeFinalization(
  repoPath: string,
  preparedPath: string,
  worktreePath: string,
  branch: string,
  baseBranch: string,
  refreshLocalBaseRef = false,
  options: AddWorktreeOptions = {},
  expectedLockReason: string,
  operation: WorktreePreparationOperation,
  captured: { lockPath?: string; targetWriter: boolean },
  knownLockPath?: string
): Promise<FinalizedPreparedWorktree> {
  const finalizeGitOptions: AddWorktreeOptions = {
    ...options,
    timeout: options.timeout ?? resolveWorktreeAddTimeoutMs()
  }
  try {
    return await runWithGitReadCacheInvalidation(async () => {
      let lockPath: string
      if (knownLockPath) {
        try {
          await verifyWorktreePreparationLockAtPath(
            knownLockPath,
            expectedLockReason,
            finalizeGitOptions.signal
          )
          lockPath = knownLockPath
        } catch {
          lockPath = await verifyWorktreePreparationLock(
            preparedPath,
            expectedLockReason,
            finalizeGitOptions
          )
        }
      } else {
        lockPath = await verifyWorktreePreparationLock(
          preparedPath,
          expectedLockReason,
          finalizeGitOptions
        )
      }
      captured.lockPath = lockPath
      const verifyOwnership = (): Promise<void> =>
        verifyWorktreePreparationLockAtPath(lockPath, expectedLockReason, finalizeGitOptions.signal)
      const [targetResult, preparedResult, hookRunResult, branchProbe] = await Promise.allSettled([
        (async () => {
          const baseContext = await resolveWorktreeAddBaseContext(
            repoPath,
            baseBranch,
            refreshLocalBaseRef,
            finalizeGitOptions,
            branch
          )
          if (baseContext.pendingLocalBaseRefRefresh) {
            operation.trackWriter(baseContext.pendingLocalBaseRefRefresh)
          }
          const targetHead =
            baseContext.effectiveBaseOid ??
            (await resolveWorktreeBaseCommitOid(
              repoPath,
              baseContext.effectiveBase,
              finalizeGitOptions
            ))
          if (!targetHead) {
            throw new Error(
              `Base ref "${baseContext.effectiveBase}" could not be resolved to a commit.`
            )
          }
          return { baseContext, targetHead }
        })(),
        readDetachedPreparedHeadOid(preparedPath, lockPath, finalizeGitOptions),
        supportsGitHookRun(preparedPath, finalizeGitOptions),
        hasBranchConditionalConfigInclude(preparedPath, finalizeGitOptions)
      ])
      // Settle every probe before failure cleanup can remove the prepared checkout.
      if (targetResult.status === 'rejected') {
        throw targetResult.reason
      }
      const { baseContext, targetHead } = targetResult.value
      if (preparedResult.status === 'rejected') {
        await baseContext.pendingLocalBaseRefRefresh
        throw preparedResult.reason
      }
      if (branchProbe.status === 'rejected') {
        await baseContext.pendingLocalBaseRefRefresh
        throw branchProbe.reason
      }
      if (branchProbe.value) {
        await baseContext.pendingLocalBaseRefRefresh
        throw new PreparedCheckoutBranchConfigError()
      }
      const canUseGitHookRun = hookRunResult.status === 'fulfilled' && hookRunResult.value
      const preparedHeadReset = preparedResult.value !== targetHead
      if (preparedHeadReset) {
        await verifyOwnership()
        await gitExecFileAsync(
          [
            ...(await checkoutWorkersGitArgs(repoPath, finalizeGitOptions)),
            ...windowsLongPathGitArgs(preparedPath),
            'reset',
            '--hard',
            targetHead
          ],
          { ...gitExecOptions(preparedPath, finalizeGitOptions), admissionClass: 'checkout' }
        )
      }

      try {
        try {
          await verifyOwnership()
          // Git >= 2.25 needs two force flags to move a locked preparation without losing its lock reason.
          await gitExecFileAsync(
            [
              ...windowsLongPathGitArgs(repoPath),
              'worktree',
              'move',
              '-f',
              '-f',
              preparedPath,
              worktreePath
            ],
            {
              ...gitExecOptions(repoPath, finalizeGitOptions),
              observeChildTermination: (terminated, writes) => {
                if (writes) {
                  captured.targetWriter = true
                }
                finalizeGitOptions.observeChildTermination?.(terminated, writes)
              }
            }
          )
        } finally {
          // The move rewrites both `.git` markers, and a failure can have rewritten one.
          invalidateWslLinkedWorktreeGitRouting(preparedPath)
          invalidateWslLinkedWorktreeGitRouting(worktreePath)
        }
        await unlinkPreparationOwnershipMarker(preparedPath, expectedLockReason, finalizeGitOptions)
        await verifyOwnership()
        await attachPreparedBranch(
          worktreePath,
          branch,
          targetHead,
          canUseGitHookRun,
          finalizeGitOptions
        )
        await verifyOwnership()
        await persistWorktreeCreationBase(
          worktreePath,
          branch,
          baseContext.effectiveBase,
          finalizeGitOptions
        )
        await trackSameNameRemoteBase(
          worktreePath,
          branch,
          baseBranch,
          baseContext.effectiveBase,
          finalizeGitOptions
        )
        await configurePushAutoSetupRemote(worktreePath, finalizeGitOptions)
        await unlockWorktreePreparationAtPath(
          lockPath,
          expectedLockReason,
          finalizeGitOptions.signal,
          operation
        )
      } catch (error) {
        await baseContext.pendingLocalBaseRefRefresh
        throw error
      }
      // Advisory refresh may settle after finalization; it does not determine checkout contents.
      const localBaseRefRefresh = await baseContext.pendingLocalBaseRefRefresh
      baseContext.updateCheckedOutLocalBase?.()
      return {
        preparedHeadReset,
        ...(localBaseRefRefresh ? { localBaseRefRefresh } : {}),
        ...(baseContext.localBaseRefUpdateSuggestion
          ? { localBaseRefUpdateSuggestion: baseContext.localBaseRefUpdateSuggestion }
          : {})
      }
    })
  } finally {
    notifyPreparedWorktreeMutation(repoPath)
  }
}
