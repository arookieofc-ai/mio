import type { GitDiffResult } from '../../../../../shared/git/diff/git-diff-compare-types'
import { fromRemoteGitDiffReply } from '../../../../../shared/git/diff/git-diff-symlink-reply'
import type {
  BulkDiscardReply,
  DiscardStagedReceipt
} from '../../../../../shared/source-control/listing/source-control-discard-all-sequence'
import { createGitCommitActionsApi } from './web-git-commit-actions-api'
import { callGitWorktreeRpc, callGitWriteRpc } from './web-git-write-rpc'
import { createGitHistoryApi } from './web-git-history-api'
import { createGitRebaseActionsApi } from './web-git-rebase-actions-api'
import { createWebGitGenerationApi } from './web-git-generation-api'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { callAbortableRuntimeEnvironment } from '../../../runtime/rpc/calls/abortable-runtime-environment-call'
import { toRuntimeWorktreeSelector } from '../../../runtime/rpc/targets/runtime-worktree-selector'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { createWebGitAtRiskLocalFilesApi } from './web-git-at-risk-local-files-api'
import { mutateGitPath, mutateGitPaths, resolveGitConflict } from './web-git-mutations'
import { requireGitStageWorktreeScopeReceipt } from '../../../../../shared/git/paths/git-stage-worktree-scope'
import {
  requireActiveEnvironment,
  updateEnvironmentFromResponse
} from '../../runtime/client/web-runtime-session'
import {
  resolveRuntimeFilePath,
  resolveRuntimeWorktreeByPath
} from '../workspaces/web-runtime-worktree-catalog'
import { createTauriNativeGitApi } from '../../tauri-native-git-api'

export const webGitStatusAbortControllers = new Map<string, AbortController>()

export async function callAbortableRuntimeStatus<TResult>(
  requestToken: string,
  params: unknown
): Promise<TResult> {
  const environment = requireActiveEnvironment()
  webGitStatusAbortControllers.get(requestToken)?.abort()
  const controller = new AbortController()
  webGitStatusAbortControllers.set(requestToken, controller)
  try {
    const response = await callAbortableRuntimeEnvironment(
      environment.id,
      'git.status',
      params,
      undefined,
      controller.signal
    )
    updateEnvironmentFromResponse(environment, response)
    if (!response.ok) {
      throw new Error(response.error.message)
    }
    return response.result as TResult
  } finally {
    if (webGitStatusAbortControllers.get(requestToken) === controller) {
      webGitStatusAbortControllers.delete(requestToken)
    }
  }
}

export function createGitApi(): NonNullable<Partial<PreloadApi>['git']> {
  const baseGit: NonNullable<Partial<PreloadApi>['git']> = {
    status: async ({
      worktreePath,
      includeIgnored,
      includeLineStats,
      bypassEffectiveUpstreamNegativeCache,
      reuseLineStats,
      branchLineTotalMergeBase,
      requestToken,
      wakeWslDistro
    }) => {
      const worktree = await resolveRuntimeWorktreeByPath(worktreePath)
      const params = {
        worktree: toRuntimeWorktreeSelector(worktree.id),
        includeIgnored,
        includeLineStats,
        bypassEffectiveUpstreamNegativeCache,
        reuseLineStats,
        ...(branchLineTotalMergeBase ? { branchLineTotalMergeBase } : {}),
        ...(wakeWslDistro ? { wakeWslDistro: true } : {})
      }
      // Why: no token = nothing to cancel (pooled); a token routes via the subscription bridge so cancelStatus can abort.
      if (!requestToken) {
        return callRuntimeResult('git.status', params)
      }
      return callAbortableRuntimeStatus(requestToken, params)
    },
    cancelStatus: async ({ requestToken }) => {
      webGitStatusAbortControllers.get(requestToken)?.abort()
    },
    setStatusUpstreamRefWatch: async () => {},
    submoduleStatus: async ({ worktreePath, submodulePath, area }) =>
      callGitWorktreeRpc('git.submoduleStatus', worktreePath, { submodulePath, area }),
    checkIgnored: async ({ worktreePath, paths }) =>
      callGitWorktreeRpc('git.checkIgnored', worktreePath, { paths }),
    ...createWebGitAtRiskLocalFilesApi(),
    // Why: the "add huge folder to .gitignore" flow is desktop-only; the web runtime makes no offer, so return no candidates.
    findHugeFoldersToIgnore: async () => [],
    appendGitignore: async () => false,
    ...createGitHistoryApi(),
    mutationInFlight: async ({ worktreePath }) =>
      callGitWorktreeRpc('git.mutationInFlight', worktreePath),
    conflictOperation: async ({ worktreePath }) =>
      callGitWorktreeRpc('git.conflictOperation', worktreePath),
    abortMerge: async ({ worktreePath }) => {
      await callGitWorktreeRpc('git.abortMerge', worktreePath)
    },
    abortRebase: async ({ worktreePath }) => {
      await callGitWorktreeRpc('git.abortRebase', worktreePath)
    },
    ...createGitRebaseActionsApi(),
    diff: async ({
      worktreePath,
      filePath,
      staged,
      compareAgainstHead,
      oldPath,
      wakeWslDistro
    }) => {
      const file = await resolveRuntimeFilePath(filePath, worktreePath)
      return callRuntimeResult<GitDiffResult>('git.diff', {
        worktree: toRuntimeWorktreeSelector(file.worktree.id),
        filePath: file.relativePath,
        staged,
        compareAgainstHead,
        ...(oldPath ? { oldPath } : {}),
        ...(wakeWslDistro ? { wakeWslDistro: true } : {})
      }).then(fromRemoteGitDiffReply)
    },
    branchCompare: async ({ worktreePath, baseRef, admissionTier }) =>
      callGitWorktreeRpc('git.branchCompare', worktreePath, {
        baseRef,
        ...(admissionTier ? { admissionTier } : {})
      }),
    commitCompare: async ({ worktreePath, commitId }) =>
      callGitWorktreeRpc('git.commitCompare', worktreePath, { commitId }),
    upstreamStatus: async ({ worktreePath, pushTarget, divergedProbeMode }) =>
      callGitWorktreeRpc('git.upstreamStatus', worktreePath, {
        pushTarget,
        ...(divergedProbeMode ? { divergedProbeMode } : {})
      }),
    fetch: ({ worktreePath, pushTarget }) =>
      callGitWriteRpc('git.fetch', worktreePath, { pushTarget }),
    syncFork: async ({ worktreePath, expectedUpstream }) =>
      callGitWorktreeRpc('git.forkSync', worktreePath, { expectedUpstream }, 60_000),
    push: ({ worktreePath, publish, pushTarget }) =>
      callGitWriteRpc('git.push', worktreePath, { publish, pushTarget }),
    pull: ({ worktreePath, pushTarget }) =>
      callGitWriteRpc('git.pull', worktreePath, { pushTarget }),
    fastForward: ({ worktreePath, pushTarget }) =>
      callGitWriteRpc('git.fastForward', worktreePath, { pushTarget }),
    branchDiff: async ({ worktreePath, filePath, compare, oldPath, wakeWslDistro }) => {
      const file = await resolveRuntimeFilePath(filePath, worktreePath)
      return callRuntimeResult('git.branchDiff', {
        worktree: toRuntimeWorktreeSelector(file.worktree.id),
        filePath: file.relativePath,
        compare,
        oldPath,
        ...(wakeWslDistro ? { wakeWslDistro: true } : {})
      })
    },
    commitDiff: async ({
      worktreePath,
      filePath,
      commitOid,
      parentOid,
      oldPath,
      wakeWslDistro
    }) => {
      const file = await resolveRuntimeFilePath(filePath, worktreePath)
      return callRuntimeResult('git.commitDiff', {
        worktree: toRuntimeWorktreeSelector(file.worktree.id),
        filePath: file.relativePath,
        commitOid,
        parentOid,
        oldPath,
        ...(wakeWslDistro ? { wakeWslDistro: true } : {})
      })
    },
    commit: ({ worktreePath, message }) => callGitWriteRpc('git.commit', worktreePath, { message }),
    ...createGitCommitActionsApi(),
    completeMerge: ({ worktreePath }) => callGitWriteRpc('git.completeMerge', worktreePath),
    ...createWebGitGenerationApi(),
    stage: async ({ worktreePath, filePath }) => mutateGitPath('git.stage', worktreePath, filePath),
    resolveConflict: async ({ worktreePath, filePath, resolution }) =>
      resolveGitConflict(worktreePath, filePath, resolution),
    bulkStage: async ({ worktreePath, filePaths, scope }) => {
      if (!scope) {
        return mutateGitPaths('git.bulkStage', worktreePath, filePaths)
      }
      // Why no paths: an older host strips `scope` and stages `filePaths`, so an empty list makes that a no-op.
      const reply = await callGitWorktreeRpc<unknown>('git.bulkStage', worktreePath, {
        filePaths: [],
        scope
      })
      requireGitStageWorktreeScopeReceipt(reply, scope)
    },
    unstage: async ({ worktreePath, filePath }) =>
      mutateGitPath('git.unstage', worktreePath, filePath),
    bulkUnstage: async ({ worktreePath, filePaths }) =>
      mutateGitPaths('git.bulkUnstage', worktreePath, filePaths),
    discard: async ({ worktreePath, filePath }) =>
      mutateGitPath('git.discard', worktreePath, filePath),
    bulkDiscard: async ({ worktreePath, filePaths, stagedPaths }) => {
      return stagedPaths
        ? callGitWorktreeRpc<DiscardStagedReceipt>('git.bulkDiscard', worktreePath, {
            filePaths: [],
            stagedPaths
          })
        : callGitWorktreeRpc<BulkDiscardReply>('git.bulkDiscard', worktreePath, { filePaths })
    },
    remoteFileUrl: async ({ worktreePath, relativePath, line, endLine }) =>
      callGitWorktreeRpc('git.remoteFileUrl', worktreePath, { relativePath, line, endLine }),
    remoteCommitUrl: async ({ worktreePath, sha }) =>
      callGitWorktreeRpc('git.remoteCommitUrl', worktreePath, { sha })
  }
  return { ...baseGit, ...createTauriNativeGitApi(baseGit) }
}
