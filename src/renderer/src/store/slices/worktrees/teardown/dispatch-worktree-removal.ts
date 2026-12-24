import { showNestedWorktreePreservedBranchesToast } from '@/components/sidebar/workspace-actions/deletion/nested-worktree-preserved-branches-toast'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { RemoveWorktreeResult } from '../../../../../../shared/worktree/create-types'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import type { DetectedWorktreeListResult } from '../../../../../../shared/worktree/types'
import { getRepoIdFromWorktreeId } from '../../../../../../shared/worktree/id'
import type { PairedRemovalProof } from './paired-worktree-removal'
import { callRuntimeRpcResponse } from '../../../../runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { toRuntimeWorktreeSelector } from '../../../../runtime/rpc/targets/runtime-worktree-selector'
import type { RemoveWorktreeOptions } from './worktree-removal-options'
import { warnIfDetachedCommitsNotSaved } from './unsaved-detached-commits-toast'
import type { WorktreeSliceGet } from '../listing/worktree-slice-types'
import {
  UNFINISHED_WORKTREE_REMOVAL_ERROR,
  isWorktreeRemovalReplyLost,
  settleLostWorktreeRemovalReply
} from './host-worktree-removal-state'
import {
  readStructuredSessionTeardownRefusal,
  StructuredSessionTeardownRefusedError
} from '../../../../../../shared/worktree/removal/structured-session-teardown-refusal'
import { RuntimeRpcCallError } from '../../../../runtime/rpc/calls/runtime-rpc-result'
import { worktreeRemovalReplyTimeoutMs } from '../../../../../../shared/worktree/removal/archive-hook-removal-gate'

/** Carry hostId across every removal transport: repoId::path alone repeats across hosts and cannot identify the confirmed copy (STA-4343). */
export async function dispatchWorktreeRemoval(args: {
  worktreeId: string
  hostId: ExecutionHostId | undefined
  force: boolean | undefined
  skipArchive: boolean
  get: WorktreeSliceGet
  target: RuntimeClientTarget
  options: RemoveWorktreeOptions | undefined
  /** Re-checks mid-flight ownership immediately before the destructive call. */
  assertCurrent: () => void
  proof?: PairedRemovalProof
}): Promise<RemoveWorktreeResult> {
  const receiptId = args.proof ? createNonSecureContextUuid() : undefined
  let result: RemoveWorktreeResult
  try {
    result = await requestWorktreeRemoval(args, receiptId)
  } catch (error) {
    // An RPC failure that carries proof is the host's answer, not a lost reply.
    if (error instanceof RuntimeRpcCallError) {
      const refusal = readStructuredSessionTeardownRefusal(error.response.error.data)
      if (refusal) {
        throw new StructuredSessionTeardownRefusedError(error.message, refusal.observation, {
          cause: error
        })
      }
    }
    // Without valid proof, an RPC runtime_error or any other thrown error still faces lost-reply recovery.
    if (args.options?.mode === 'forget-local' || !isWorktreeRemovalReplyLost(error)) {
      throw error
    }
    const settle = () =>
      settleLostWorktreeRemovalReply(args.get, {
        worktreeId: args.worktreeId,
        hostId: args.hostId,
        replyError: error
      })
    if (!args.proof || !receiptId) {
      await settle()
      return {}
    }
    const read = () => readConfirmedHostRow(args, receiptId, error)
    let confirmed = await read()
    if (confirmed.row?.removing) {
      await settle()
      confirmed = await read()
    }
    if (confirmed.row) {
      throw new Error(confirmed.row.removalError ?? UNFINISHED_WORKTREE_REMOVAL_ERROR)
    }
    const { receipt } = confirmed
    if (!receipt || receipt.worktreeId !== args.worktreeId || receipt.hostId !== args.hostId) {
      throw error
    }
    result = receipt.result
  }
  // The host answered: decode outside recovery, so no reply text can start it.
  showNestedWorktreePreservedBranchesToast(result?.nestedPreservedBranches)
  warnIfDetachedCommitsNotSaved(result)
  return result
}

// A replacement server's empty listing cannot confirm a lost reply.
async function readConfirmedHostRow(
  {
    worktreeId,
    target,
    proof,
    skipArchive,
    options
  }: Parameters<typeof dispatchWorktreeRemoval>[0],
  removalReceiptId: string,
  replyError: unknown
) {
  if (!proof?.samePairing()) {
    throw replyError
  }
  const repo = getRepoIdFromWorktreeId(worktreeId)
  const read = () =>
    callRuntimeRpcResponse<
      DetectedWorktreeListResult & {
        removalReceipt?: { worktreeId: string; hostId: string; result: RemoveWorktreeResult }
      }
    >(
      target,
      'worktree.detectedList',
      { repo, removalReceiptId },
      {
        expectedEnvironmentRuntimeId: proof.runtimeId,
        expectedEnvironmentPairingRevision: proof.revision(),
        timeoutMs: worktreeRemovalReplyTimeoutMs(
          !skipArchive,
          options?.approvedNestedWorktrees?.length
        )
      }
    )
  // Retry a broken connection once, only for the read. Only a deletion refusal may forget a stale mirror.
  const { result, _meta } = await read().catch((error) => {
    if (proof.samePairing() && isWorktreeRemovalReplyLost(error)) {
      return read().catch(() => {
        throw replyError
      })
    }
    throw replyError
  })
  if (
    !proof.samePairing() ||
    _meta?.runtimeId !== proof.runtimeId ||
    !result.authoritative ||
    result.repoId !== repo
  ) {
    throw replyError
  }
  return {
    row: result.worktrees.find((row) => row.id === worktreeId),
    receipt: result.removalReceipt
  }
}

async function requestWorktreeRemoval(
  args: Parameters<typeof dispatchWorktreeRemoval>[0],
  receiptId: string | undefined
): Promise<RemoveWorktreeResult> {
  const { worktreeId, hostId, force, skipArchive, target, options, proof } = args
  const forgetLocalOnly = options?.mode === 'forget-local'
  const snapshotPruneBatch = options?.snapshotPruneBatchId
    ? { snapshotPruneBatchId: options.snapshotPruneBatchId }
    : {}
  if (forgetLocalOnly) {
    return window.api.worktrees.forgetLocal({ worktreeId, hostId, ...snapshotPruneBatch })
  }
  const beforeSend = () => {
    args.assertCurrent()
    options?.assertBeforeDispatch?.()
  }
  if (target.kind === 'local') {
    beforeSend()
    return window.api.worktrees.remove({
      worktreeId,
      hostId,
      force,
      ...(options?.approvedNestedWorktrees
        ? { approvedNestedWorktrees: options.approvedNestedWorktrees }
        : {}),
      allowUnverifiedPtyStop: options?.allowUnverifiedPtyStop === true,
      ...(options?.discardSubmoduleWork === true ? { discardSubmoduleWork: true } : {}),
      allowFailedArchiveHook: options?.allowFailedArchiveHook === true,
      skipArchive,
      ...snapshotPruneBatch
    })
  }
  const effectiveHostId =
    proof || options?.sameIdSurvivingHostId != null
      ? hostId
      : qualifyRuntimeCallHost(target, hostId)
  const selector = toRuntimeWorktreeSelector(worktreeId)
  const reply = await callRuntimeRpcResponse<RemoveWorktreeResult & { removed?: boolean }>(
    target,
    'worktree.rm',
    {
      worktree: proof ? { selector, runtimeId: proof.runtimeId, receiptId } : selector,
      ...(proof ? { waitForBackgroundRemoval: true } : {}),
      ...(effectiveHostId ? { hostId: effectiveHostId } : {}),
      force,
      allowUnverifiedPtyStop: options?.allowUnverifiedPtyStop === true,
      // Send waiver only when true; older hosts silently strip unknown params at this version boundary.
      ...(options?.discardSubmoduleWork === true ? { discardSubmoduleWork: true } : {}),
      ...(options?.allowFailedArchiveHook === true ? { allowFailedArchiveHook: true } : {}),
      ...(options?.approvedNestedWorktrees
        ? { approvedNestedWorktrees: options.approvedNestedWorktrees }
        : {}),
      runHooks: !skipArchive
    },
    {
      // Why (#19334): the host may run an archive hook before it decides anything, then waits for
      // Git's delete before it replies; outlast both when a hook can run.
      timeoutMs: worktreeRemovalReplyTimeoutMs(
        !skipArchive,
        options?.approvedNestedWorktrees?.length
      ),
      beforeSend,
      expectedEnvironmentPairingRevision: proof?.revision(),
      expectedEnvironmentRuntimeId: proof?.runtimeId,
      // Deleting a workspace is the user's act: it may wake an idle-stopped WSL host (#46567).
      wake: true
    }
  )
  if (
    proof &&
    (reply._meta?.runtimeId !== proof.runtimeId ||
      !proof.samePairing() ||
      reply.result?.removed !== true)
  ) {
    throw new Error(UNFINISHED_WORKTREE_REMOVAL_ERROR)
  }
  return reply.result
}

export function qualifyRuntimeCallHost(
  target: RuntimeClientTarget,
  hostId: ExecutionHostId | undefined
): ExecutionHostId | undefined {
  const parsedHost = parseExecutionHostId(hostId)
  if (
    target.kind === 'environment' &&
    parsedHost?.kind === 'runtime' &&
    parsedHost.environmentId === target.environmentId
  ) {
    return undefined
  }
  return hostId
}
