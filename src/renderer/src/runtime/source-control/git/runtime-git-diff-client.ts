import { requestWorktreeGit } from './runtime-git-worktree-request'
import type {
  GitBranchCompareResult,
  GitCommitCompareResult,
  GitDiffResult
} from '../../../../../shared/git/diff/git-diff-compare-types'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '../../rpc/calls/runtime-rpc-result'
import { GIT_DIFF_TOO_LARGE_CODE } from '../../../../../shared/git/diff/git-diff-transport-budget'
import { fromRemoteGitDiffReply } from '../../../../../shared/git/diff/git-diff-symlink-reply'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

/** Showing a diff tab or its Retry: a user act that may start a stopped WSL distro (E9). */
type GitDiffWakeOptions = { wakeWslDistro?: boolean }

function requestGitDiff(
  context: RuntimeGitContext,
  method: 'git.diff' | 'git.branchDiff' | 'git.commitDiff',
  args: { filePath: string },
  options: GitDiffWakeOptions | undefined,
  local: (owner: {
    worktreePath: string
    connectionId?: string
    wakeWslDistro?: true
  }) => Promise<GitDiffResult>
): Promise<GitDiffResult> {
  if (context.target.kind === 'local' || !context.worktreeId) {
    return orTooLargeForConnection(
      local({
        worktreePath: resolveLocalWorktreePath(context),
        connectionId: context.connectionId,
        ...(options?.wakeWslDistro && !context.connectionId ? { wakeWslDistro: true } : {})
      })
    )
  }
  const reply = callRuntimeRpc<GitDiffResult>(
    context.target,
    method,
    {
      worktree: toRuntimeWorktreeSelector(context.worktreeId),
      ...args,
      ...(options?.wakeWslDistro ? { wakeWslDistro: true } : {})
    },
    { timeoutMs: 15_000 }
  )
  return orTooLargeForConnection(method === 'git.diff' ? reply.then(fromRemoteGitDiffReply) : reply)
}

const TOO_LARGE_FOR_CONNECTION: GitDiffResult = {
  kind: 'binary',
  originalContent: '',
  modifiedContent: '',
  originalIsBinary: true,
  modifiedIsBinary: true,
  tooLarge: true,
  tooLargeForConnection: true
}

// Why: a remote host refuses a diff past its reply budget; that is a render mode, like the local read cap, not a failure.
async function orTooLargeForConnection(read: Promise<GitDiffResult>): Promise<GitDiffResult> {
  try {
    return await read
  } catch (error) {
    if (error instanceof RuntimeRpcCallError && error.code === GIT_DIFF_TOO_LARGE_CODE) {
      return TOO_LARGE_FOR_CONNECTION
    }
    throw error
  }
}

export async function getRuntimeGitDiff(
  context: RuntimeGitContext,
  args: { filePath: string; staged: boolean; compareAgainstHead?: boolean; oldPath?: string },
  options?: GitDiffWakeOptions
): Promise<GitDiffResult> {
  return requestGitDiff(context, 'git.diff', args, options, (owner) =>
    window.api.git.diff({
      ...owner,
      filePath: args.filePath,
      staged: args.staged,
      compareAgainstHead: args.compareAgainstHead,
      ...(args.oldPath ? { oldPath: args.oldPath } : {})
    })
  )
}

export async function getRuntimeGitBranchCompare(
  context: RuntimeGitContext,
  baseRef: string,
  admissionTier: 'interactive' | 'background' = 'interactive'
): Promise<GitBranchCompareResult> {
  return requestWorktreeGit(context, 'git.branchCompare', { baseRef, admissionTier }, (args) =>
    window.api.git.branchCompare(args)
  )
}

export async function getRuntimeGitCommitCompare(
  context: RuntimeGitContext,
  commitId: string
): Promise<GitCommitCompareResult> {
  return requestWorktreeGit(context, 'git.commitCompare', { commitId }, (args) =>
    window.api.git.commitCompare(args)
  )
}

export async function getRuntimeGitBranchDiff(
  context: RuntimeGitContext,
  args: {
    compare: { baseRef: string; baseOid: string; headOid: string; mergeBase: string }
    filePath: string
    oldPath?: string
  },
  options?: GitDiffWakeOptions
): Promise<GitDiffResult> {
  return requestGitDiff(context, 'git.branchDiff', args, options, (owner) =>
    window.api.git.branchDiff({
      ...owner,
      compare: args.compare,
      filePath: args.filePath,
      oldPath: args.oldPath
    })
  )
}

export async function getRuntimeGitCommitDiff(
  context: RuntimeGitContext,
  args: {
    commitOid: string
    parentOid?: string | null
    filePath: string
    oldPath?: string
  },
  options?: GitDiffWakeOptions
): Promise<GitDiffResult> {
  return requestGitDiff(context, 'git.commitDiff', args, options, (owner) =>
    window.api.git.commitDiff({
      ...owner,
      commitOid: args.commitOid,
      parentOid: args.parentOid,
      filePath: args.filePath,
      oldPath: args.oldPath
    })
  )
}
