import {
  resolveWorktreeOperationRouteResult,
  resolveWorktreeOperationRouteResultForHost
} from '@/lib/workspace/ownership/worktree-operation-route'
import {
  isRuntimeRepoNotFoundError,
  isRuntimeSelectorNotFoundError
} from '../listing/runtime-worktree-rpc-errors'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { dispatchWorktreeRemoval } from './dispatch-worktree-removal'
import type { HostQualifiedRemovalStart } from './host-qualified-worktree-removal'
import { resolveSameIdSurvivingHostId } from './host-qualified-worktree-row-removal'
import {
  getRuntimeEnvironmentRegistration,
  getRuntimeEnvironmentRevision,
  resolveContinuedRuntimeEnvironmentRevision
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'

import { runtimeEnvironmentCapabilityProof } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { WORKTREE_REMOVE_HOST_QUALIFIED_RUNTIME_CAPABILITY } from '../../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import type { WorktreeSliceGet } from '../listing/worktree-slice-types'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { translate } from '@/i18n/i18n'
export class PairedServerUpdateRequiredRemovalError extends Error {}

export function remoteHostCollisionError(): Error {
  return new Error(
    translate(
      'auto.store.slices.workspace.cleanup.hostCollision',
      'Error: this workspace exists on multiple hosts at the same path'
    )
  )
}

function pairedServerUpdateRequiredForHostCollisionError(serverName?: string): Error {
  const trimmedName = serverName?.trim()
  return new PairedServerUpdateRequiredRemovalError(
    trimmedName
      ? translate(
          'auto.store.slices.workspace.cleanup.hostCollisionUpdateNamedServer',
          'This workspace exists on multiple hosts at the same path. Update Mio on {{server}} to remove it safely.',
          { server: trimmedName }
        )
      : translate(
          'auto.store.slices.workspace.cleanup.hostCollisionUpdateServer',
          'This workspace exists on multiple hosts at the same path. Update Mio on the paired server to remove it safely.'
        )
  )
}

async function capturePairedRemoval(
  target: Extract<RuntimeClientTarget, { kind: 'environment' }>,
  hostId: ExecutionHostId | null,
  get: WorktreeSliceGet
) {
  if (!hostId) {
    throw remoteHostCollisionError()
  }
  const id = target.environmentId
  const registration = getRuntimeEnvironmentRegistration(id)
  const proof = await runtimeEnvironmentCapabilityProof(
    id,
    WORKTREE_REMOVE_HOST_QUALIFIED_RUNTIME_CAPABILITY,
    undefined,
    { wake: true }
  )
  const { pairingRevision } = proof
  if (
    pairingRevision === undefined ||
    typeof proof.runtimeId !== 'string' ||
    !proof.runtimeId.trim()
  ) {
    throw remoteHostCollisionError()
  }
  if (!proof.supported) {
    const serverName = get().runtimeEnvironments?.find((entry) => entry.id === id)?.name
    throw pairedServerUpdateRequiredForHostCollisionError(serverName)
  }
  const revision = () =>
    resolveContinuedRuntimeEnvironmentRevision(id, pairingRevision) ?? pairingRevision
  const samePairing = () =>
    getRuntimeEnvironmentRevision(id) === revision() &&
    (revision() !== pairingRevision || getRuntimeEnvironmentRegistration(id) === registration)
  if (!samePairing()) {
    throw remoteHostCollisionError()
  }
  return { runtimeId: proof.runtimeId, revision, samePairing }
}
export type PairedRemovalProof = Awaited<ReturnType<typeof capturePairedRemoval>>

type RemovalDispatch = Omit<
  Parameters<typeof dispatchWorktreeRemoval>[0],
  'proof' | 'assertCurrent'
>

export async function removeFromConfirmedHost(
  request: RemovalDispatch,
  requiredExecutionHostId: ExecutionHostId | null,
  sameIdSurvivingHostId: ExecutionHostId | null,
  removalGenerationGuard: Extract<HostQualifiedRemovalStart, { ok: true }>['removalGenerationGuard']
) {
  const { worktreeId, hostId, target, get, options } = request
  const paired = target.kind === 'environment' && options?.mode !== 'forget-local'
  const hasTwin = () =>
    sameIdSurvivingHostId != null ||
    resolveSameIdSurvivingHostId(get(), worktreeId, hostId ?? null) !== null
  const proof =
    paired && hasTwin()
      ? await capturePairedRemoval(target, requiredExecutionHostId, get)
      : undefined
  const assertPairing = () => {
    if (proof && !proof.samePairing()) {
      throw remoteHostCollisionError()
    }
  }
  const assertCurrent = () => {
    removalGenerationGuard?.assertCurrent()
    assertPairing()
    if (paired && !proof && hasTwin()) {
      throw remoteHostCollisionError()
    }
  }
  try {
    const removalResult = await dispatchWorktreeRemoval({ ...request, proof, assertCurrent })
    assertPairing()
    return { removalResult, assertPairing, proof, snapshotPruneHandledByLocalMain: !paired }
  } catch (error) {
    if (
      !paired ||
      (proof &&
        (!(error instanceof RuntimeRpcCallError) ||
          error.response._meta?.runtimeId !== proof.runtimeId)) ||
      !(isRuntimeRepoNotFoundError(error) || isRuntimeSelectorNotFoundError(error))
    ) {
      throw error
    }
    assertPairing()
    if (!proof && hasTwin()) {
      throw remoteHostCollisionError()
    }
    // Missing means stale mirror; ambiguous or changed ownership must fail closed.
    const currentResolution = requiredExecutionHostId
      ? resolveWorktreeOperationRouteResultForHost(get(), worktreeId, requiredExecutionHostId)
      : resolveWorktreeOperationRouteResult(get(), worktreeId)
    if (currentResolution.kind === 'ambiguous') {
      throw error
    }
    if (currentResolution.kind === 'resolved') {
      removalGenerationGuard?.assertCurrent()
    }
    try {
      const removalResult = await window.api.worktrees.forgetLocal({
        worktreeId,
        hostId,
        ...(options?.snapshotPruneBatchId
          ? { snapshotPruneBatchId: options.snapshotPruneBatchId }
          : {})
      })
      assertPairing()
      return { removalResult, assertPairing, proof, snapshotPruneHandledByLocalMain: true }
    } catch (fallbackError) {
      // Preserve the remote verdict as fallback failure context.
      throw new Error(
        fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
        { cause: error }
      )
    }
  }
}
