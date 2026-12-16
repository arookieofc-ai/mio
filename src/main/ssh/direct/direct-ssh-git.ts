import { assertValidBranchName } from '../../git/worktrees/checkout/checkout'
import { stableInFlightKey } from '../../../shared/concurrency/in-flight-promise-dedupe'
import { StatusPorcelainParser } from '../../../shared/git/status/git-status-porcelain-parser'
import { parseUnmergedEntry } from '../../../shared/git/status/git-status-conflict-entries'
import { parseWorktreeList } from '../../../shared/git/worktrees/git-worktree-porcelain-parser'
import type { LocalGitProvider } from '../../providers/git/local-provider'
import { isSshCommandExitError } from '../remote-exec/remote-exec-command'
import { directConnection, directGit, remotePaths } from './direct-ssh-workspace'
import { readDirectFile } from './direct-ssh-files'

function unsupported(): never {
  throw new Error('Run this Git operation in the SSH terminal or use Mio Server.')
}

const pendingDirectGitReads = new WeakMap<
  ReturnType<typeof directConnection>,
  Map<string, Promise<string>>
>()

function directReadGit(id: string, root: string, args: readonly string[]): Promise<string> {
  const connection = directConnection(id)
  const key = stableInFlightKey([id, connection.getConnectGeneration(), root, args])
  let reads = pendingDirectGitReads.get(connection)
  const pending = reads?.get(key)
  if (pending) {
    return pending
  }
  if (!reads) {
    reads = new Map()
    pendingDirectGitReads.set(connection, reads)
    queueMicrotask(() => pendingDirectGitReads.delete(connection))
  }
  const read = directGit(id, root, args)
  reads.set(key, read)
  return read
}

export function directGitProvider(id: string, root: string): LocalGitProvider {
  const read = (...args: string[]) => directReadGit(id, root, ['--literal-pathspecs', ...args])
  const git = (...args: string[]) => {
    pendingDirectGitReads.delete(directConnection(id))
    return directGit(id, root, ['--literal-pathspecs', ...args])
  }
  const mutate = async (...args: string[]) => {
    await git(...args)
  }
  const status = async () => {
    const parser = new StatusPorcelainParser()
    parser.update(await read('status', '--porcelain=v2', '--branch', '--untracked-files=all'), 0)
    parser.finish()
    const { head, branch, upstreamName, upstreamAheadBehind } = parser.branch
    const entries = parser.entries
    for (const line of parser.unmergedLines) {
      if (!/^[0-7]{6}$/.test(line.split(' ')[6])) {
        continue
      }
      const entry = await parseUnmergedEntry(root, line)
      if (entry) {
        entries.push(entry)
      }
    }
    return {
      entries,
      head,
      branch,
      conflictOperation: 'unknown' as const,
      upstreamStatus: {
        hasUpstream: !!upstreamName,
        upstreamName,
        ahead: upstreamAheadBehind?.ahead ?? 0,
        behind: upstreamAheadBehind?.behind ?? 0
      }
    }
  }
  const show = async (spec: string) => {
    try {
      return await read('show', spec)
    } catch (error) {
      if (
        isSshCommandExitError(error) &&
        error.exitCode === 128 &&
        /does not exist|not in the index|exists on disk|invalid object name/i.test(error.message)
      ) {
        return ''
      }
      throw error
    }
  }
  const workingText = async (path: string) => {
    try {
      return (
        await readDirectFile(id, root, remotePaths(root).join(root, path), 10 * 1024 * 1024)
      ).toString('utf8')
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return ''
      }
      throw error
    }
  }
  return {
    getStatus: status,
    getUpstreamStatus: async () => (await status()).upstreamStatus,
    listWorktrees: async () => parseWorktreeList(await read('worktree', 'list', '--porcelain')),
    listLocalBranches: async () => ({
      current: (await read('branch', '--show-current')).trim() || null,
      branches: (await read('branch', '--format=%(refname:short)')).split(/\r?\n/).filter(Boolean)
    }),
    getDiff: async (_, file, staged, head, oldPath) => {
      const originalContent = await show(`${staged || head ? 'HEAD' : ''}:${oldPath ?? file}`)
      const modifiedContent = staged ? await show(`:${file}`) : await workingText(file)
      if (originalContent.includes('\0') || modifiedContent.includes('\0')) {
        return {
          kind: 'binary',
          originalContent: '',
          modifiedContent: '',
          originalIsBinary: true,
          modifiedIsBinary: true
        }
      }
      return {
        kind: 'text',
        originalContent,
        modifiedContent,
        originalIsBinary: false,
        modifiedIsBinary: false
      }
    },
    stageFile: (_, file) => mutate('add', '--', file),
    unstageFile: (_, file) => mutate('reset', '--', file),
    bulkStageFiles: async (_, files, scope) => {
      if (scope) {
        await mutate('add', scope === 'all' ? '-A' : '-u', '--', '.')
      } else if (files.length) {
        await mutate('add', '--', ...files)
      }
    },
    bulkUnstageFiles: async (_, files) => {
      if (files.length) {
        await mutate('reset', '--', ...files)
      }
    },
    commit: async (_, message) => {
      await mutate('commit', '-m', message)
      return { success: true }
    },
    fetchRemote: (_, target) => (target ? unsupported() : mutate('fetch')),
    fastForwardBranch: (_, target) => (target ? unsupported() : mutate('pull', '--ff-only')),
    pullBranch: (_, target) => (target ? unsupported() : mutate('pull', '--ff-only')),
    pushBranch: (_, publish, target, options) =>
      target || publish || options?.forceWithLease ? unsupported() : mutate('push'),
    exec: async (args) => ({ stdout: await git(...args), stderr: '' }),
    checkIgnoredPaths: async (_, files) => {
      if (!files.length) {
        return []
      }
      try {
        return (await directReadGit(id, root, ['check-ignore', '-z', '--', ...files]))
          .split('\0')
          .filter(Boolean)
      } catch (error) {
        if (isSshCommandExitError(error) && error.exitCode === 1) {
          return []
        }
        throw error
      }
    },
    getRemoteFileUrl: async () => null,
    getRemoteCommitUrl: async () => null,
    getSubmoduleStatus: unsupported,
    getHistoryRefs: unsupported,
    getHistory: unsupported,
    applyCommit: unsupported,
    recoverSequencer: unsupported,
    completeMerge: unsupported,
    getStagedCommitContext: unsupported,
    getBlame: unsupported,
    resolveConflict: unsupported,
    discardChanges: unsupported,
    bulkDiscardChanges: unsupported,
    discardStagedChanges: unsupported,
    detectConflictOperation: unsupported,
    abortMerge: unsupported,
    abortRebase: unsupported,
    continueRebase: unsupported,
    readRebaseAutoStash: unsupported,
    getBranchCompare: unsupported,
    getCommitCompare: unsupported,
    rebaseFromBase: unsupported,
    syncForkDefaultBranch: unsupported,
    getCommitDiff: unsupported,
    isGitRepo: unsupported,
    createBranch: async (_, name, oid) => {
      assertValidBranchName(name)
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(oid)) {
        throw new Error('Expected a full git object id')
      }
      await mutate('branch', '--no-track', '--', name, `${oid}^{commit}`)
      return { outcome: 'landed', branch: name, commitId: oid.toLowerCase() }
    },
    checkoutBranch: async (_, branch, creation, detached) => {
      assertValidBranchName(branch)
      if (creation?.kind === 'remote') {
        assertValidBranchName(creation.startPoint)
        await mutate('checkout', '--track', '-b', branch, creation.startPoint, '--')
      } else if (creation?.kind === 'new') {
        await mutate('checkout', '--no-track', '-b', branch, '--')
      } else if (detached) {
        await mutate('checkout', '--detach', `${branch}^{commit}`, '--')
      } else {
        await mutate('checkout', branch, '--')
      }
      return { skippedPaths: [] }
    }
  }
}
