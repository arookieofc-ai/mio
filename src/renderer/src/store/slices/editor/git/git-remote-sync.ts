import type { EditorGet, EditorSet } from '../types/editor-set-get'
import type { EditorSlice } from '../types/editor-slice'
import { resolveGitOperationTarget } from './git-operation-target'
import { toast } from 'sonner'
import { refreshAfterBranchChange } from './git-remote-mutation-upstream-refresh'
import { beginRemoteMutationUpstreamRefresh } from '@/components/right-sidebar/source-control/sync/git-status-refresh-ordering'
import { localizedDivergedTwinsNextStep } from '@/components/right-sidebar/source-control/review/source-control-primary-action'
import { translate } from '@/i18n/i18n'
import type { RebaseFromBaseResult } from '../../../../../../shared/git/status/git-status-types'
import {
  fetchRuntimeGit,
  getRuntimeGitUpstreamStatus,
  pullRuntimeGit,
  pushRuntimeGit,
  rebaseRuntimeGitFromBase
} from '@/runtime/source-control/git/runtime-git-sync-client'
import {
  SyncRequiresReviewError,
  markSyncPushStageError,
  resolveRemoteOperationErrorMessage
} from '@/lib/source-control/remote/source-control-remote-error'
import {
  hasUpstreamPatchIdCollision,
  shouldForcePushWithLeaseForUpstream
} from '../../../../../../shared/git/remotes/git-upstream-status'

export function createGitRemoteSync(
  _set: EditorSet,
  get: EditorGet
): Pick<EditorSlice, 'syncBranch' | 'rebaseFromBase' | 'fetchBranch'> {
  return {
    syncBranch: async (worktreeId, worktreePath, connectionId, pushTarget, options) => {
      const target = resolveGitOperationTarget(get(), worktreeId, options)
      const context = { target, worktreeId, worktreePath, connectionId }
      const endRemoteOperation = get().beginRemoteOperation('sync', worktreeId)
      let inPushStage = false
      try {
        await fetchRuntimeGit(context, pushTarget)
        const upstreamStatusBeforePull = await getRuntimeGitUpstreamStatus(context, pushTarget)
        const divergedTwins = hasUpstreamPatchIdCollision(upstreamStatusBeforePull)
        if (shouldForcePushWithLeaseForUpstream(upstreamStatusBeforePull) || divergedTwins) {
          // Keep the comparison that stopped Sync even if a pre-fetch poll finishes later.
          beginRemoteMutationUpstreamRefresh(worktreeId)
          get().setUpstreamStatus(worktreeId, upstreamStatusBeforePull)
          throw new SyncRequiresReviewError(
            divergedTwins
              ? localizedDivergedTwinsNextStep('pull', upstreamStatusBeforePull.upstreamName)
              : undefined
          )
        }
        await pullRuntimeGit(context, pushTarget)
        // Why: push only if the pull left local commits ahead of the remote; skip the no-op push after a pure fast-forward.
        const upstreamStatus = await getRuntimeGitUpstreamStatus(context, pushTarget, {
          divergedProbeMode: 'fast'
        })
        if (upstreamStatus.ahead > 0) {
          inPushStage = true
          await pushRuntimeGit(context, { pushTarget })
        }
      } catch (error) {
        toast.error(
          resolveRemoteOperationErrorMessage(error, { isSync: true, isSyncPushStage: inPushStage })
        )
        throw inPushStage ? markSyncPushStageError(error) : error
      } finally {
        endRemoteOperation()
      }
      void refreshAfterBranchChange(get, context, pushTarget, inPushStage)
    },
    rebaseFromBase: async (
      worktreeId,
      worktreePath,
      baseRef,
      connectionId,
      pushTarget,
      options
    ) => {
      const target = resolveGitOperationTarget(get(), worktreeId, options)
      const context = { target, worktreeId, worktreePath, connectionId }
      const endRemoteOperation = get().beginRemoteOperation('rebase', worktreeId)
      let result: RebaseFromBaseResult
      try {
        result = await rebaseRuntimeGitFromBase(context, baseRef)
      } catch (error) {
        toast.error(resolveRemoteOperationErrorMessage(error, { isRebase: true }))
        throw error
      } finally {
        endRemoteOperation()
      }
      void refreshAfterBranchChange(get, context, pushTarget)
      if (result.autostashConflict) {
        // The rebase landed, so this is not a failure, but it is not a clean success either.
        toast.warning(
          translate(
            'auto.components.right.sidebar.SourceControl.rebaseAutostashConflict',
            "Rebased. Your uncommitted changes didn't reapply cleanly; they're saved in the stash."
          )
        )
      }
      return result
    },
    fetchBranch: async (worktreeId, worktreePath, connectionId, pushTarget, options) => {
      const target = resolveGitOperationTarget(get(), worktreeId, options)
      const context = { target, worktreeId, worktreePath, connectionId }
      const endRemoteOperation = get().beginRemoteOperation('fetch', worktreeId)
      try {
        await fetchRuntimeGit(context, pushTarget)
      } catch (error) {
        toast.error(resolveRemoteOperationErrorMessage(error, { isFetch: true }))
        throw error
      } finally {
        endRemoteOperation()
      }
      void refreshAfterBranchChange(get, context, pushTarget, false)
    }
  }
}
