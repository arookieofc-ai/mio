import type {
  GitForkSyncExpectedUpstream,
  GitForkSyncResult
} from '../../../../../shared/git/remotes/git-fork-sync'
import type { GitUpstreamDivergedProbeMode } from '../../../../../shared/git/remotes/git-upstream-status'
import type {
  GitAbortOperationRequest,
  GitUpstreamStatus,
  RebaseFromBaseResult
} from '../../../../../shared/git/status/git-status-types'
import { GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS } from '../../../../../shared/git/commands/git-write-rpc-timeout'
import { REBASE_FROM_BASE_RPC_TIMEOUT_MS } from '../../../../../shared/git/remotes/git-rebase-source'
import type { GitPushTarget } from '../../../../../shared/worktree/types'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '../../rpc/calls/runtime-rpc-result'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

function expectedRunIdentityParams(request: GitAbortOperationRequest) {
  return request.expectedRunIdentity ? { expectedRunIdentity: request.expectedRunIdentity } : {}
}

async function runRuntimeGitAbort(
  context: RuntimeGitContext,
  request: GitAbortOperationRequest,
  method: 'abortMerge' | 'abortRebase'
): Promise<void> {
  const target = context.target
  const expected = expectedRunIdentityParams(request)
  if (target.kind === 'local' || !context.worktreeId) {
    await window.api.git[method]({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      ...expected
    })
    return
  }
  // Older servers drop the unknown field and abort as before.
  await callRuntimeRpc(
    target,
    `git.${method}`,
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), ...expected },
    { timeoutMs: 30_000 }
  )
}

export async function abortRuntimeGitMerge(
  context: RuntimeGitContext,
  request: GitAbortOperationRequest = {}
): Promise<void> {
  return runRuntimeGitAbort(context, request, 'abortMerge')
}

export async function abortRuntimeGitRebase(
  context: RuntimeGitContext,
  request: GitAbortOperationRequest = {}
): Promise<void> {
  return runRuntimeGitAbort(context, request, 'abortRebase')
}

export async function getRuntimeGitUpstreamStatus(
  context: RuntimeGitContext,
  pushTarget?: GitPushTarget,
  options?: { background?: boolean; divergedProbeMode?: GitUpstreamDivergedProbeMode }
): Promise<GitUpstreamStatus> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.upstreamStatus({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      ...(pushTarget ? { pushTarget } : {}),
      ...(options?.divergedProbeMode ? { divergedProbeMode: options.divergedProbeMode } : {})
    })
  }
  return callRuntimeRpc<GitUpstreamStatus>(
    target,
    'git.upstreamStatus',
    {
      worktree: toRuntimeWorktreeSelector(context.worktreeId),
      ...(pushTarget ? { pushTarget } : {}),
      ...(options?.divergedProbeMode ? { divergedProbeMode: options.divergedProbeMode } : {})
    },
    { timeoutMs: 15_000, background: options?.background }
  )
}

async function runRuntimeGitPushTargetMutation(
  context: RuntimeGitContext,
  method: 'fetch' | 'pull' | 'fastForward',
  pushTarget?: GitPushTarget
): Promise<void> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    await window.api.git[method]({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      ...(context.worktreeId ? { worktreeId: context.worktreeId } : {}),
      ...(pushTarget ? { pushTarget } : {})
    })
    return
  }
  await callRuntimeRpc(
    target,
    `git.${method}`,
    {
      worktree: toRuntimeWorktreeSelector(context.worktreeId),
      ...(pushTarget ? { pushTarget } : {})
    },
    { timeoutMs: 30_000, responseTimeoutMs: GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS }
  )
}

export async function fetchRuntimeGit(
  context: RuntimeGitContext,
  pushTarget?: GitPushTarget
): Promise<void> {
  return runRuntimeGitPushTargetMutation(context, 'fetch', pushTarget)
}

export async function syncRuntimeGitForkDefaultBranch(
  context: RuntimeGitContext,
  expectedUpstream: GitForkSyncExpectedUpstream
): Promise<GitForkSyncResult> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.syncFork({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      expectedUpstream
    })
  }
  return callRuntimeRpc<GitForkSyncResult>(
    target,
    'git.forkSync',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), expectedUpstream },
    { timeoutMs: 60_000 }
  )
}

export async function pullRuntimeGit(
  context: RuntimeGitContext,
  pushTarget?: GitPushTarget
): Promise<void> {
  return runRuntimeGitPushTargetMutation(context, 'pull', pushTarget)
}

export async function fastForwardRuntimeGit(
  context: RuntimeGitContext,
  pushTarget?: GitPushTarget
): Promise<void> {
  return runRuntimeGitPushTargetMutation(context, 'fastForward', pushTarget)
}

export async function rebaseRuntimeGitFromBase(
  context: RuntimeGitContext,
  baseRef: string
): Promise<RebaseFromBaseResult> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.rebaseFromBase({
      worktreePath: resolveLocalWorktreePath(context),
      baseRef,
      connectionId: context.connectionId
    })
  }
  // Older hosts answer { ok: true } only, which reads as no autostash conflict.
  return callRuntimeRpc<RebaseFromBaseResult>(
    target,
    'git.rebaseFromBase',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), baseRef },
    { timeoutMs: REBASE_FROM_BASE_RPC_TIMEOUT_MS }
  )
}

export async function pushRuntimeGit(
  context: RuntimeGitContext,
  args: { publish?: boolean; pushTarget?: GitPushTarget; forceWithLease?: boolean } = {}
): Promise<void> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    await window.api.git.push({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      ...(context.worktreeId ? { worktreeId: context.worktreeId } : {}),
      ...(args.publish !== undefined ? { publish: args.publish } : {}),
      ...(args.pushTarget !== undefined ? { pushTarget: args.pushTarget } : {}),
      ...(args.forceWithLease !== undefined ? { forceWithLease: args.forceWithLease } : {})
    })
    return
  }
  await callRuntimeRpc(
    target,
    'git.push',
    {
      worktree: toRuntimeWorktreeSelector(context.worktreeId),
      ...(args.publish !== undefined ? { publish: args.publish } : {}),
      ...(args.pushTarget !== undefined ? { pushTarget: args.pushTarget } : {}),
      ...(args.forceWithLease !== undefined ? { forceWithLease: args.forceWithLease } : {})
    },
    { timeoutMs: 30_000, responseTimeoutMs: GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS }
  )
}

export async function commitRuntimeGit(
  context: RuntimeGitContext,
  message: string,
  timeoutMs = 30_000
): Promise<{ success: boolean; error?: string }> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.commit({
      worktreePath: resolveLocalWorktreePath(context),
      message,
      connectionId: context.connectionId
    })
  }
  return callRuntimeRpc<{ success: boolean; error?: string }>(
    target,
    'git.commit',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), message },
    {
      timeoutMs,
      // Keep an explicit longer caller budget while never waiting less than the write policy.
      responseTimeoutMs: Math.max(timeoutMs, GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS)
    }
  )
}

export async function completeRuntimeGitMerge(
  context: RuntimeGitContext
): Promise<{ success: boolean; error?: string }> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.completeMerge({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId
    })
  }
  try {
    return await callRuntimeRpc<{ success: boolean; error?: string }>(
      target,
      'git.completeMerge',
      { worktree: toRuntimeWorktreeSelector(context.worktreeId) },
      { timeoutMs: 30_000, responseTimeoutMs: GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS }
    )
  } catch (error) {
    if (error instanceof RuntimeRpcCallError && error.code === 'method_not_found') {
      return {
        success: false,
        error: translate(
          'auto.runtime.runtimeGitSyncClient.completeMergeNeedsNewerHost',
          'Completing a merge needs a newer Mio on this host. Update Mio on that host.'
        )
      }
    }
    throw error
  }
}
