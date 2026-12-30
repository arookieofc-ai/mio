import type { WorktreeSlice } from '../worktree-slice-contract'
import { parseExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { WorktreeSliceGet, WorktreeSliceSet } from '../listing/worktree-slice-types'
import { toast } from 'sonner'
import { callRuntimeRpc } from '../../../../runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetForWorkspaceOwner } from '@/lib/workspace/ownership/resolve-owner'
import { toRuntimeWorktreeSelector } from '../../../../runtime/rpc/targets/runtime-worktree-selector'
import {
  preservedBranchCleanupKey,
  type PreservedBranchCleanup
} from '../../../../../../shared/git/branches/preserved-branch-cleanup'
import type { ForceDeleteWorktreeBranchResult } from '../../../../../../shared/worktree/create-types'

import { preservedBranchRuntimeTargetByCleanupKey } from './preserved-branch-cleanup-target'
import { ambiguousWorkspaceOwnerMessage } from '@/lib/workspace/ownership/duplicate-paired-servers'
import { notPendingMessage } from '../../../../../../shared/git/branches/preserved-branch-force-delete-refusal'
import {
  preservedBranchFailureDescription,
  preservedBranchFailureTitleNode
} from '@/components/sidebar/workspace-actions/deletion/preserved-branch-failure-rows'
import {
  hostMultiplePendingMessage,
  PreservedBranchRendererRefusal,
  preservedBranchFailureCopy,
  toPreservedBranchForceDeleteFailure
} from './preserved-branch-force-delete-failure'

export function createForceDeletePreservedBranch(
  _set: WorktreeSliceSet,
  get: WorktreeSliceGet
): WorktreeSlice['forceDeletePreservedBranch'] {
  return async (worktreeId, branchName, expectedHead, options) => {
    try {
      const requestedCleanup: PreservedBranchCleanup = {
        worktreeId,
        branchName,
        expectedHead,
        ...(options?.hostId ? { hostId: options.hostId } : {}),
        ...(options?.runtimeEnvironmentId
          ? { runtimeEnvironmentId: options.runtimeEnvironmentId }
          : {})
      }
      const requestedCleanupKey = preservedBranchCleanupKey(requestedCleanup)
      const exactRetainedTarget = preservedBranchRuntimeTargetByCleanupKey.get(requestedCleanupKey)
      const matchingRetainedTargets = exactRetainedTarget
        ? [exactRetainedTarget]
        : [...preservedBranchRuntimeTargetByCleanupKey.values()].filter(
            ({ cleanup }) =>
              cleanup.worktreeId === worktreeId &&
              cleanup.branchName === branchName &&
              cleanup.expectedHead === expectedHead
          )
      const retainedTarget =
        exactRetainedTarget ??
        (options?.hostId || options?.runtimeEnvironmentId || matchingRetainedTargets.length !== 1
          ? undefined
          : matchingRetainedTargets[0])
      if ((options?.hostId || options?.runtimeEnvironmentId) && !retainedTarget) {
        throw new PreservedBranchRendererRefusal(
          'cleanup_not_pending',
          notPendingMessage(branchName)
        )
      }
      // Refuse an ambiguous route before it can target another host’s branch.
      if (!retainedTarget && matchingRetainedTargets.length > 1) {
        throw new PreservedBranchRendererRefusal(
          'host_multiple_pending',
          hostMultiplePendingMessage(branchName)
        )
      }
      const cleanupHostId = options?.hostId ?? retainedTarget?.cleanup.hostId
      // Why: the removed row no longer records its nested HUB owner, so retain the deletion-time route.
      const target =
        retainedTarget?.target ?? runtimeTargetForWorkspaceOwner(get(), { workspaceId: worktreeId })
      if (!target) {
        throw new Error(ambiguousWorkspaceOwnerMessage(get(), worktreeId))
      }
      const proof = retainedTarget?.proof
      const assertPairing = () => {
        if (proof && !proof.samePairing()) {
          throw new PreservedBranchRendererRefusal(
            'cleanup_not_pending',
            notPendingMessage(branchName)
          )
        }
      }
      assertPairing()
      const parsedCleanupHost = parseExecutionHostId(cleanupHostId)
      const effectiveHostId =
        target.kind === 'environment' &&
        parsedCleanupHost?.kind === 'runtime' &&
        parsedCleanupHost.environmentId === target.environmentId
          ? undefined
          : cleanupHostId
      const branch = {
        branchName,
        expectedHead,
        ...(effectiveHostId ? { hostId: effectiveHostId } : {})
      }
      const result =
        target.kind === 'local'
          ? await window.api.worktrees.forceDeletePreservedBranch({ worktreeId, ...branch })
          : await callRuntimeRpc<ForceDeleteWorktreeBranchResult>(
              target,
              'worktree.forceDeleteBranch',
              { worktree: toRuntimeWorktreeSelector(worktreeId), ...branch },
              {
                timeoutMs: 15_000,
                beforeSend: assertPairing,
                expectedEnvironmentRuntimeId: proof?.runtimeId,
                expectedEnvironmentPairingRevision: proof?.revision()
              }
            )
      preservedBranchRuntimeTargetByCleanupKey.delete(
        retainedTarget ? preservedBranchCleanupKey(retainedTarget.cleanup) : requestedCleanupKey
      )
      return { ok: true as const, ...result }
    } catch (err) {
      const failure = toPreservedBranchForceDeleteFailure(err, branchName)
      if (options?.suppressToast !== true) {
        toast.error(preservedBranchFailureTitleNode(branchName), {
          description: preservedBranchFailureDescription(failure),
          // Stays until dismissed so keyboard and screen reader users can reach Details.
          ...(preservedBranchFailureCopy(failure).detail !== undefined
            ? { duration: Infinity, dismissible: true }
            : {})
        })
      }
      return failure
    }
  }
}
