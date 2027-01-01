import { requestWorktreeGit } from './runtime-git-worktree-request'
import type {
  GitHistoryItemRef,
  GitHistoryOptions,
  GitHistoryResult
} from '../../../../../shared/git/history/git-history-types'
import type { GitMutationInFlight } from '../../../../../shared/git/commands/git-mutation-in-flight'
import type {
  GitConflictOperation,
  GitStagingArea,
  GitStatusResult
} from '../../../../../shared/git/status/git-status-types'
import type { WorktreeAtRiskLocalFiles } from '../../../../../shared/worktree/removal/at-risk-local-files'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

export async function getRuntimeGitStatus(
  context: RuntimeGitContext,
  options?: {
    admissionTier?: 'interactive' | 'status' | 'background'
    includeIgnored?: boolean
    includeLineStats?: boolean
    bypassEffectiveUpstreamNegativeCache?: boolean
    reuseLineStats?: boolean
    branchLineTotalMergeBase?: string
    signal?: AbortSignal
    /** A user act that may start a stopped WSL distro; local status only. */
    wakeWslDistro?: boolean
  }
): Promise<GitStatusResult> {
  const target = context.target
  const params = {
    ...(options?.admissionTier ? { admissionTier: options.admissionTier } : {}),
    ...(options?.includeIgnored ? { includeIgnored: true } : {}),
    ...(options?.includeLineStats === false ? { includeLineStats: false } : {}),
    ...(options?.bypassEffectiveUpstreamNegativeCache
      ? { bypassEffectiveUpstreamNegativeCache: true }
      : {}),
    ...(options?.reuseLineStats ? { reuseLineStats: true } : {}),
    ...(options?.branchLineTotalMergeBase
      ? { branchLineTotalMergeBase: options.branchLineTotalMergeBase }
      : {})
  }
  if (target.kind === 'local' || !context.worktreeId) {
    return callLocalGitStatus(
      {
        worktreePath: resolveLocalWorktreePath(context),
        connectionId: context.connectionId,
        ...params,
        ...(options?.wakeWslDistro && !context.connectionId ? { wakeWslDistro: true } : {})
      },
      options?.signal
    )
  }
  return callRuntimeRpc<GitStatusResult>(
    target,
    'git.status',
    {
      worktree: toRuntimeWorktreeSelector(context.worktreeId),
      ...params,
      ...(options?.wakeWslDistro ? { wakeWslDistro: true } : {})
    },
    {
      timeoutMs: 15_000,
      // Why: idle safety refreshes stay pooled; activity refreshes need cancellation.
      ...(options?.reuseLineStats ? {} : { signal: options?.signal })
    }
  )
}

export async function setRuntimeGitStatusUpstreamRefWatch(
  context: RuntimeGitContext,
  args: { executionHostId: string; branch?: string; upstreamName?: string }
): Promise<void> {
  const target = context.target
  if (target.kind !== 'local' || !context.worktreeId) {
    return
  }
  await window.api.git.setStatusUpstreamRefWatch({
    worktreeId: context.worktreeId,
    worktreePath: resolveLocalWorktreePath(context),
    executionHostId: args.executionHostId,
    ...(context.connectionId ? { connectionId: context.connectionId } : {}),
    ...(args.branch ? { branch: args.branch } : {}),
    ...(args.upstreamName ? { upstreamName: args.upstreamName } : {})
  })
}

let nextGitStatusRequestToken = 0

function createGitRequestAbortError(): Error {
  const error = new Error('Git request aborted')
  error.name = 'AbortError'
  return error
}

async function callLocalGitStatus(
  args: Parameters<Window['api']['git']['status']>[0],
  signal?: AbortSignal
): Promise<GitStatusResult> {
  if (!signal) {
    return window.api.git.status(args)
  }
  if (signal.aborted) {
    throw createGitRequestAbortError()
  }
  const requestToken = `git-status-${Date.now()}-${++nextGitStatusRequestToken}`
  const cancel = (): void => {
    void window.api.git.cancelStatus({ requestToken }).catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const status = await window.api.git.status({ ...args, requestToken })
    // Why: best-effort cancellation must not publish a late result as fresh.
    if (signal.aborted) {
      throw createGitRequestAbortError()
    }
    return status
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export async function getRuntimeGitSubmoduleStatus(
  context: RuntimeGitContext,
  submodulePath: string,
  area: GitStagingArea = 'unstaged'
): Promise<GitStatusResult> {
  return requestWorktreeGit(context, 'git.submoduleStatus', { submodulePath, area }, (args) =>
    window.api.git.submoduleStatus(args)
  )
}

export { getRuntimeGitIgnoredPaths } from './runtime-git-ignored-paths'

export async function getRuntimeWorktreeAtRiskLocalFiles(
  context: RuntimeGitContext,
  signal?: AbortSignal
): Promise<WorktreeAtRiskLocalFiles> {
  if (context.target.kind === 'local' || !context.worktreeId) {
    const args = {
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId
    }
    return signal ? callLocalAtRiskLocalFiles(args, signal) : window.api.git.atRiskLocalFiles(args)
  }
  return callRuntimeRpc<WorktreeAtRiskLocalFiles>(
    context.target,
    'git.atRiskLocalFiles',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId) },
    { timeoutMs: 15_000, ...(signal ? { signal } : {}) }
  )
}

let nextAtRiskLocalFilesRequestToken = 0

async function callLocalAtRiskLocalFiles(
  args: { worktreePath: string; connectionId?: string },
  signal: AbortSignal
): Promise<WorktreeAtRiskLocalFiles> {
  if (signal.aborted) {
    throw createGitRequestAbortError()
  }
  const requestToken = `git-at-risk-${Date.now()}-${++nextAtRiskLocalFilesRequestToken}`
  // Why: a closed preview must stop main's queued git ls-files and file comparisons, not just drop the result.
  const cancel = (): void => {
    void window.api.git.cancelAtRiskLocalFiles({ requestToken }).catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const files = await window.api.git.atRiskLocalFiles({ ...args, requestToken })
    if (signal.aborted) {
      throw createGitRequestAbortError()
    }
    return files
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export async function getRuntimeGitRefs(
  context: RuntimeGitContext,
  query?: string
): Promise<GitHistoryItemRef[]> {
  return requestWorktreeGit(context, 'git.refs', { query }, (args) => window.api.git.refs(args))
}

export async function getRuntimeGitHistory(
  context: RuntimeGitContext,
  /** `wakeWslDistro`: Refresh, a user act that may start a stopped WSL distro. Local only. */
  { wakeWslDistro, ...options }: GitHistoryOptions & { wakeWslDistro?: boolean } = {}
): Promise<GitHistoryResult> {
  return readRuntimeGitHistory(context, options, wakeWslDistro)
}

async function readRuntimeGitHistory(
  context: RuntimeGitContext,
  options: GitHistoryOptions,
  wakeWslDistro?: boolean
): Promise<GitHistoryResult> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.history({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      ...options,
      ...(wakeWslDistro && !context.connectionId ? { wakeWslDistro: true } : {})
    })
  }
  return callRuntimeRpc<GitHistoryResult>(
    target,
    'git.history',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), ...options },
    { timeoutMs: 15_000 }
  )
}

export async function getRuntimeGitConflictOperation(
  context: RuntimeGitContext,
  options?: { background?: boolean }
): Promise<GitConflictOperation> {
  return requestWorktreeGit(
    context,
    'git.conflictOperation',
    {},
    (args) => window.api.git.conflictOperation(args),
    { timeoutMs: 15_000, background: options?.background }
  )
}

export async function getRuntimeGitMutationInFlight(
  context: RuntimeGitContext
): Promise<GitMutationInFlight> {
  return requestWorktreeGit(context, 'git.mutationInFlight', {}, (args) =>
    window.api.git.mutationInFlight(args)
  )
}
