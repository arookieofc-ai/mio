import { requestWorktreeGit } from './runtime-git-worktree-request'
import type { GitAbortOperationRequest } from '../../../../../shared/git/status/git-status-types'
import type {
  GitCommitAction,
  GitCommitActionResult
} from '../../../../../shared/git/commands/git-commit-action'
import { GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS } from '../../../../../shared/git/commands/git-write-rpc-timeout'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

export async function createRuntimeGitBranch(
  context: RuntimeGitContext,
  name: string,
  startPoint: string,
  beforeSend?: () => void
): Promise<GitCommitActionResult> {
  return requestWorktreeGit(
    context,
    'git.createBranch',
    { name, startPoint },
    (args) => window.api.git.createBranch(args),
    { timeoutMs: 30_000, beforeSend }
  )
}

export async function cherryPickRuntimeGit(
  context: RuntimeGitContext,
  commitId: string,
  beforeSend?: () => void
): Promise<GitCommitActionResult> {
  return requestWorktreeGit(
    context,
    'git.cherryPick',
    { commitId },
    (args) => window.api.git.cherryPick(args),
    { timeoutMs: 30_000, responseTimeoutMs: GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS, beforeSend }
  )
}

export async function revertRuntimeGit(
  context: RuntimeGitContext,
  commitId: string,
  beforeSend?: () => void
): Promise<GitCommitActionResult> {
  return requestWorktreeGit(
    context,
    'git.revert',
    { commitId },
    (args) => window.api.git.revert(args),
    { timeoutMs: 30_000, responseTimeoutMs: GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS, beforeSend }
  )
}

export async function sequencerAbortRuntimeGit(
  context: RuntimeGitContext,
  operation: GitCommitAction,
  request: GitAbortOperationRequest = {}
): Promise<void> {
  const expected = request.expectedRunIdentity
    ? { expectedRunIdentity: request.expectedRunIdentity }
    : {}
  if (context.target.kind === 'local' || !context.worktreeId) {
    return window.api.git.sequencerAbort({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      operation,
      ...expected
    })
  }
  // Older servers drop the unknown field and abort as before.
  await callRuntimeRpc(
    context.target,
    'git.sequencerAbort',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), operation, ...expected },
    { timeoutMs: 30_000 }
  )
}

export async function sequencerContinueRuntimeGit(
  context: RuntimeGitContext,
  operation: GitCommitAction
): Promise<GitCommitActionResult | void> {
  if (context.target.kind === 'local' || !context.worktreeId) {
    return window.api.git.sequencerContinue({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      operation
    })
  }
  const result = await callRuntimeRpc<GitCommitActionResult | { ok: boolean }>(
    context.target,
    'git.sequencerContinue',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), operation },
    { timeoutMs: 30_000, responseTimeoutMs: GIT_WRITE_RPC_RESPONSE_TIMEOUT_MS }
  )
  return typeof result === 'object' && result !== null && 'outcome' in result ? result : undefined
}
