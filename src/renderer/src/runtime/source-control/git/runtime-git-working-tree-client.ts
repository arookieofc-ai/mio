import { requestWorktreeGit } from './runtime-git-worktree-request'
import {
  requireGitStageWorktreeScopeReceipt,
  type GitStageWorktreeScope
} from '../../../../../shared/git/paths/git-stage-worktree-scope'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'
import type { ConflictResolution } from '../../../../../shared/source-control/listing/source-control-entry-actions'
import type {
  BulkDiscardResult,
  DiscardStagedResult
} from '../../../../../shared/source-control/listing/source-control-discard-all-sequence'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '../../rpc/calls/runtime-rpc-result'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

type RuntimeGitPathMethod = 'stage' | 'unstage' | 'discard'
type RuntimeGitBulkPathMethod = 'bulkStage' | 'bulkUnstage'

async function updateRuntimeGitPath(
  context: RuntimeGitContext,
  filePath: string,
  method: RuntimeGitPathMethod
): Promise<void> {
  await requestWorktreeGit(context, `git.${method}`, { filePath }, (args) =>
    window.api.git[method](args)
  )
}

async function bulkUpdateRuntimeGitPaths(
  context: RuntimeGitContext,
  filePaths: string[],
  method: RuntimeGitBulkPathMethod
): Promise<void> {
  await requestWorktreeGit(context, `git.${method}`, { filePaths }, (args) =>
    window.api.git[method](args)
  )
}

export function stageRuntimeGitPath(context: RuntimeGitContext, filePath: string): Promise<void> {
  return updateRuntimeGitPath(context, filePath, 'stage')
}

export function unstageRuntimeGitPath(context: RuntimeGitContext, filePath: string): Promise<void> {
  return updateRuntimeGitPath(context, filePath, 'unstage')
}

export function discardRuntimeGitPath(context: RuntimeGitContext, filePath: string): Promise<void> {
  return updateRuntimeGitPath(context, filePath, 'discard')
}

export function bulkStageRuntimeGitPaths(
  context: RuntimeGitContext,
  filePaths: string[]
): Promise<void> {
  return bulkUpdateRuntimeGitPaths(context, filePaths, 'bulkStage')
}

export function bulkUnstageRuntimeGitPaths(
  context: RuntimeGitContext,
  filePaths: string[]
): Promise<void> {
  return bulkUpdateRuntimeGitPaths(context, filePaths, 'bulkUnstage')
}

export async function bulkDiscardRuntimeGitPaths(
  context: RuntimeGitContext,
  filePaths: string[]
): Promise<BulkDiscardResult> {
  const reply = await requestWorktreeGit(context, 'git.bulkDiscard', { filePaths }, (args) =>
    window.api.git.bulkDiscard(args)
  )
  return { refused: reply?.refused ?? [] }
}

export async function discardStagedRuntimeGitPaths(
  context: RuntimeGitContext,
  stagedPaths: string[]
): Promise<DiscardStagedResult> {
  // Older hosts ignore stagedPaths; empty ordinary paths make their request a no-op.
  const receipt = await requestWorktreeGit(
    context,
    'git.bulkDiscard',
    { filePaths: [], stagedPaths },
    (args) => window.api.git.bulkDiscard(args)
  )
  if (receipt?.discardedStaged !== true) {
    throw new Error(
      translate(
        'auto.runtime.runtimeGitWorkingTreeClient.discardStagedNeedsNewerHost',
        'Safe staged discard needs a newer Mio on this host. Update Mio, or use Unstage and review the changes before discarding.'
      )
    )
  }
  return { keptWorktreePaths: receipt.keptWorktreePaths ?? [] }
}

export async function resolveRuntimeGitConflict(
  context: RuntimeGitContext,
  filePath: string,
  resolution: ConflictResolution
): Promise<void> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    await window.api.git.resolveConflict({
      worktreePath: resolveLocalWorktreePath(context),
      filePath,
      resolution,
      connectionId: context.connectionId
    })
    return
  }
  try {
    await callRuntimeRpc(
      target,
      'git.resolveConflict',
      { worktree: toRuntimeWorktreeSelector(context.worktreeId), filePath, resolution },
      { timeoutMs: 15_000 }
    )
  } catch (error) {
    if (error instanceof RuntimeRpcCallError && error.code === 'method_not_found') {
      throw new Error(
        translate(
          'auto.runtime.runtimeGitWorkingTreeClient.resolveConflictNeedsNewerHost',
          'Resolving conflicts needs a newer Mio on this host. Update Mio on that host.'
        )
      )
    }
    throw error
  }
}

/** Stage every change the host sees, for a capped listing that cannot name them all. */
export async function stageRuntimeGitWorktreeScope(
  context: RuntimeGitContext,
  scope: GitStageWorktreeScope
): Promise<void> {
  const target = context.target
  // Why no paths: an older host strips `scope` and stages `filePaths`, so an empty list makes that a no-op.
  if (target.kind === 'local' || !context.worktreeId) {
    await window.api.git.bulkStage({
      worktreePath: resolveLocalWorktreePath(context),
      filePaths: [],
      connectionId: context.connectionId,
      scope
    })
    return
  }
  const reply = await callRuntimeRpc<unknown>(
    target,
    'git.bulkStage',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), filePaths: [], scope },
    { timeoutMs: 15_000 }
  )
  requireGitStageWorktreeScopeReceipt(reply, scope)
}

export async function getRuntimeGitRemoteCommitUrl(
  context: RuntimeGitContext,
  args: { sha: string }
): Promise<string | null> {
  return requestWorktreeGit(context, 'git.remoteCommitUrl', { sha: args.sha }, (local) =>
    window.api.git.remoteCommitUrl(local)
  )
}
