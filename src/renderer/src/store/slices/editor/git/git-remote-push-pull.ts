import type { EditorGet, EditorSet } from '../types/editor-set-get'
import type { EditorSlice } from '../types/editor-slice'
import { resolveGitOperationTarget } from './git-operation-target'
import { toast } from 'sonner'
import { refreshAfterBranchChange } from './git-remote-mutation-upstream-refresh'
import {
  fetchRuntimeGit,
  pullRuntimeGit,
  pushRuntimeGit,
  fastForwardRuntimeGit
} from '@/runtime/source-control/git/runtime-git-sync-client'
import {
  isNonFastForwardRemoteError,
  resolveRemoteOperationErrorMessage
} from '@/lib/source-control/remote/source-control-remote-error'

export function createGitRemotePushPull(
  _set: EditorSet,
  get: EditorGet
): Pick<EditorSlice, 'pushBranch' | 'pullBranch' | 'fastForwardBranch'> {
  return {
    pushBranch: async (
      worktreeId,
      worktreePath,
      publish = false,
      connectionId,
      pushTarget,
      options = {}
    ) => {
      const target = resolveGitOperationTarget(get(), worktreeId, options)
      const context = { target, worktreeId, worktreePath, connectionId }
      const endRemoteOperation = get().beginRemoteOperation(
        publish ? 'publish' : options.forceWithLease === true ? 'force_push' : 'push',
        worktreeId
      )
      let shouldRefreshAfterRejectedPush = false
      try {
        await pushRuntimeGit(context, {
          publish,
          pushTarget,
          forceWithLease: options.forceWithLease
        })
      } catch (error) {
        shouldRefreshAfterRejectedPush = isNonFastForwardRemoteError(error)
        toast.error(
          resolveRemoteOperationErrorMessage(error, {
            publish,
            isPush: !publish && options.forceWithLease !== true,
            isForcePush: !publish && options.forceWithLease === true
          })
        )
        throw error
      } finally {
        endRemoteOperation()
        if (shouldRefreshAfterRejectedPush) {
          // Why: the rejected push proved the branch moved; fetch first so legacy base-tracking worktrees discover origin/<branch>, then refresh ahead/behind.
          void fetchRuntimeGit(context, pushTarget)
            .catch(() => undefined)
            .then(() => refreshAfterBranchChange(get, context, pushTarget, false))
        }
      }
      void refreshAfterBranchChange(get, context, pushTarget)
    },
    pullBranch: async (worktreeId, worktreePath, connectionId, pushTarget, options) => {
      const target = resolveGitOperationTarget(get(), worktreeId, options)
      const context = { target, worktreeId, worktreePath, connectionId }
      const endRemoteOperation = get().beginRemoteOperation('pull', worktreeId)
      try {
        await pullRuntimeGit(context, pushTarget)
      } catch (error) {
        toast.error(resolveRemoteOperationErrorMessage(error))
        throw error
      } finally {
        endRemoteOperation()
      }
      void refreshAfterBranchChange(get, context, pushTarget)
    },
    fastForwardBranch: async (worktreeId, worktreePath, connectionId, pushTarget, options) => {
      const target = resolveGitOperationTarget(get(), worktreeId, options)
      const context = { target, worktreeId, worktreePath, connectionId }
      const endRemoteOperation = get().beginRemoteOperation('fast_forward', worktreeId)
      try {
        await fastForwardRuntimeGit(context, pushTarget)
      } catch (error) {
        toast.error(resolveRemoteOperationErrorMessage(error, { isFastForward: true }))
        throw error
      } finally {
        endRemoteOperation()
      }
      void refreshAfterBranchChange(get, context, pushTarget)
    }
  }
}
