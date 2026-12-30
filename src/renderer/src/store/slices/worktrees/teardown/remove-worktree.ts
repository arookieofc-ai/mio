import { getRepoIdFromWorktreeId } from '../../../../../../shared/worktree/id'
import { parseExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { ensureHooksConfirmed } from '@/runtime/repo-hooks/ensure-hooks-confirmed'
import { runtimeTargetForOwnerEnvironment } from '../../../../runtime/rpc/targets/runtime-client-target'
import { forgetHugeRepoWarningDismissalsForWorktrees } from '@/lib/source-control/warnings/source-control-huge-repo-warning-dismissals'
import { forgetWorktreeSleepIntent } from '@/lib/workspace/sleep/worktree-sleep-intent'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import {
  beginHostQualifiedRemoval,
  completeSameIdHostScopedRemoval,
  findWorktreeOnConfirmedHost
} from './host-qualified-worktree-removal'
import {
  resolveSameIdSurvivingHostId,
  prepareHostScopedRemovalCompletion
} from './host-qualified-worktree-row-removal'
import {
  classifyWorktreeRemovalFailure,
  getLockedWorktreeRemovalReason
} from '../../../../../../shared/worktree/removal/removal'
import { StructuredSessionTeardownRefusedError } from '../../../../../../shared/worktree/removal/structured-session-teardown-refusal'
import '../../../../../../shared/git/branches/preserved-branch-cleanup'
import { getWorktreeDeleteStateKey } from './worktree-delete-state'
import { pruneHostedReviewLinkMutationGenerations } from '../metadata/hosted-review-link-mutation'
import { rememberAuthoritativelyRemovedWorktrees } from '../listing/authoritative-worktree-removal-memory'
import { rememberPreservedBranchCleanup } from './preserved-branch-cleanup-target'
import { recordRemovedWorktreeSnapshotPrune } from './removed-worktree-snapshot-prune'
import { retireRemovedWorktreeCommitDrafts } from '@/lib/source-control/drafts/source-control-commit-draft-session'
import {
  removeFromConfirmedHost,
  PairedServerUpdateRequiredRemovalError
} from './paired-worktree-removal'
import { tearDownRemovedWorktreeRendererState } from './removed-worktree-renderer-teardown'
import {
  captureWorktreeStateBeforeRemoval,
  retireWorktreeDraftOwners
} from './worktree-state-before-removal'
import { resolveWorktreeRemovalPreference } from './worktree-removal-preference'
import { completePreservedBranchCleanup } from './complete-preserved-branch-cleanup'
import type { WorktreeSlice } from '../worktree-slice-contract'
import type { WorktreeSliceGet, WorktreeSliceSet } from '../listing/worktree-slice-types'

export function createRemoveWorktree(
  set: WorktreeSliceSet,
  get: WorktreeSliceGet
): WorktreeSlice['removeWorktree'] {
  return async (removalTarget, force, options) => {
    const worktreeId = removalTarget.id
    const policy = resolveWorktreeRemovalPreference(get().settings, force, options)
    // Enforce confirmed-host routing at this shared delete boundary so sidebar and cleanup cannot diverge onto same-ID twins (STA-4343).
    const requiredExecutionHostId = removalTarget.executionHostId
    const start = beginHostQualifiedRemoval(
      get,
      worktreeId,
      requiredExecutionHostId,
      policy.forgetLocalOnly,
      options?.ignoreWorkspaceCleanupScanSurvivors === true
    )
    if (!start.ok) {
      return { ok: false, error: start.error }
    }
    const {
      removalRoute,
      hostId,
      removalGenerationGuard,
      sameIdSurvivingHostId: catalogSurvivorHostId
    } = start
    const sameIdSurvivingHostId = catalogSurvivorHostId ?? options?.sameIdSurvivingHostId ?? null
    const deleteStateKey = getWorktreeDeleteStateKey(get(), worktreeId, requiredExecutionHostId)
    const deleteMark = {
      isDeleting: true,
      phase: 'deleting' as const,
      ...(requiredExecutionHostId ? { executionHostId: requiredExecutionHostId } : {}),
      error: null,
      canForceDelete: false,
      forceDeleteReason: null
    }
    set((s) => ({
      deleteStateByWorktreeId: { ...s.deleteStateByWorktreeId, [deleteStateKey]: deleteMark }
    }))

    try {
      // forget-local touches no remote/archive hooks; read current trust so concurrent same-repo deletes share one approval.
      const skipArchive = policy.forgetLocalOnly
        ? true
        : (await ensureHooksConfirmed(
            get,
            getRepoIdFromWorktreeId(worktreeId),
            'archive',
            hostId,
            removalRoute?.runtimeEnvironmentId
          )) === 'skip'

      const worktreeBeforeRemoval = findWorktreeOnConfirmedHost(
        get,
        worktreeId,
        requiredExecutionHostId
      )
      let beforeRemoval = captureWorktreeStateBeforeRemoval(get(), worktreeId, hostId)
      if (!policy.forgetLocalOnly) {
        removalGenerationGuard?.assertCurrent()
      }
      // Why: forget-local clears Mio's records via local IPC regardless of host — the remote is gone or unreachable.
      const target = runtimeTargetForOwnerEnvironment(removalRoute?.runtimeEnvironmentId ?? null)
      const { removalResult, assertPairing, proof, snapshotPruneHandledByLocalMain } =
        await removeFromConfirmedHost(
          {
            worktreeId,
            hostId,
            force: policy.force,
            skipArchive,
            get,
            target,
            options: policy.options
          },
          requiredExecutionHostId,
          sameIdSurvivingHostId,
          removalGenerationGuard
        )
      assertPairing()
      retireRemovedWorktreeCommitDrafts(worktreeId, requiredExecutionHostId ?? hostId)
      beforeRemoval = retireWorktreeDraftOwners(beforeRemoval)

      if (!snapshotPruneHandledByLocalMain) {
        await recordRemovedWorktreeSnapshotPrune({
          worktreeId,
          hostId,
          snapshotPruneBatchId: options?.snapshotPruneBatchId
        })
      }

      assertPairing()
      // Same-ID survivor keeps shared surfaces; remove only confirmed host row, but still clean its unshared VM (completeSameIdHostScopedRemoval).
      if (requiredExecutionHostId) {
        const currentSameIdSurvivingHostId = resolveSameIdSurvivingHostId(
          get(),
          worktreeId,
          requiredExecutionHostId,
          options?.ignoreWorkspaceCleanupScanSurvivors === true
        )
        const confirmedSurvivingHostId = currentSameIdSurvivingHostId ?? sameIdSurvivingHostId
        if (confirmedSurvivingHostId) {
          const sameIdStillSurvives = prepareHostScopedRemovalCompletion(
            set,
            worktreeId,
            requiredExecutionHostId,
            confirmedSurvivingHostId,
            options?.ignoreWorkspaceCleanupScanSurvivors === true
          )
          if (sameIdStillSurvives) {
            return await completeSameIdHostScopedRemoval({
              set,
              get,
              worktreeId,
              requiredExecutionHostId,
              removalResult,
              removalRoute,
              target,
              worktreeBeforeRemoval,
              suppressPreservedBranchToast: options?.suppressPreservedBranchToast === true,
              proof,
              assertPairing,
              rowAlreadyDropped: true
            })
          }
        }
      }

      // Why: invalidate stale probes once deletion is authoritative, so an old toast can't mutate a same-path replacement.
      forgetHugeRepoWarningDismissalsForWorktrees([worktreeId])
      forgetWorktreeSleepIntent(worktreeId)
      // Record unreachable forget-local removal to fence in-flight metadata reads; disconnected polls cannot correct resurrection.
      if (hostId && parseExecutionHostId(hostId)?.kind === 'ssh') {
        rememberAuthoritativelyRemovedWorktrees(hostId, [worktreeId])
      }

      const worktreeDisplayName = worktreeBeforeRemoval?.displayName?.trim()
      if (worktreeDisplayName && hostId) {
        try {
          await window.api.automations?.snapshotWorkspaceName?.({
            workspaceId: worktreeId,
            hostId,
            displayName: worktreeDisplayName
          })
        } catch (error) {
          // Why: snapshotting automation labels is best-effort; a stale preload/test harness must not block removal.
          console.warn('Failed to snapshot automation workspace name:', error)
        }
      }

      assertPairing()
      await tearDownRemovedWorktreeRendererState({
        set,
        get,
        worktreeId,
        hostId,
        requiredExecutionHostId,
        beforeRemoval,
        catalogVersion: removalResult?.catalogVersion,
        confirmedDiscards: options?.confirmedDiscards
      })
      assertPairing()
      const preservedBranch = removalResult?.preservedBranch
      const cleanup = rememberPreservedBranchCleanup(
        worktreeId,
        preservedBranch,
        hostId,
        removalRoute,
        target,
        proof
      )
      const branchCleanupOptions = {
        ...(hostId ? { hostId } : {}),
        ...(removalRoute?.runtimeEnvironmentId
          ? { runtimeEnvironmentId: removalRoute.runtimeEnvironmentId }
          : {})
      }
      const autoDeletedBranch = await completePreservedBranchCleanup({
        get,
        worktreeId,
        removalResult,
        worktreeBeforeRemoval,
        branchCleanupOptions,
        suppressToast: options?.suppressPreservedBranchToast === true
      })
      pruneHostedReviewLinkMutationGenerations([worktreeId])
      return preservedBranch && cleanup && !autoDeletedBranch
        ? {
            ok: true as const,
            preservedBranch: {
              ...preservedBranch,
              ...(cleanup.hostId ? { hostId: cleanup.hostId } : {}),
              ...(cleanup.runtimeEnvironmentId
                ? { runtimeEnvironmentId: cleanup.runtimeEnvironmentId }
                : {})
            }
          }
        : { ok: true as const }
    } catch (err) {
      // Why: git refusing a non-force delete for dirty/untracked files is a handled user decision, not an app error.
      console.warn('Failed to remove worktree:', err)
      // Strip IPC/channel wrappers so the user-facing refusal leads the toast.
      const error = readIpcErrorDetail(err) ?? (err instanceof Error ? err.message : String(err))
      const sessionRefusal = err instanceof StructuredSessionTeardownRefusedError ? err.data : null
      // Only archive-hook refusal can be retried via waiver rather than state repair; expose that toast choice (#19334).
      const { forceDeleteReason, canWaiveArchiveHook, locked } = classifyWorktreeRemovalFailure(
        error,
        {
          force: policy.force === true,
          allowUnverifiedPtyStop: policy.options?.allowUnverifiedPtyStop === true,
          discardSubmoduleWork: policy.options?.discardSubmoduleWork === true
        },
        sessionRefusal
      )
      const failure = {
        ok: false as const,
        error,
        ...(err instanceof PairedServerUpdateRequiredRemovalError
          ? { reasonCode: 'paired-server-update-required' as const }
          : {})
      }
      if (get().deleteStateByWorktreeId[deleteStateKey] !== deleteMark) {
        return { ...failure, superseded: true as const }
      }
      set((s) => ({
        deleteStateByWorktreeId: {
          ...s.deleteStateByWorktreeId,
          [deleteStateKey]: {
            isDeleting: false,
            ...(requiredExecutionHostId ? { executionHostId: requiredExecutionHostId } : {}),
            error,
            canForceDelete: forceDeleteReason !== null,
            forceDeleteReason,
            ...(canWaiveArchiveHook ? { canWaiveArchiveHook: true } : {}),
            ...(locked ? { lockReason: getLockedWorktreeRemovalReason(error) } : {})
          }
        }
      }))
      return failure
    }
  }
}
