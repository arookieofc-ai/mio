import * as path from 'node:path'
import {
  removeSafeUntrackedDiscardTarget,
  removeSafeUntrackedDiscardTargets
} from '../../../../shared/git/paths/git-discard-path-safety'
import { partitionTrackedPathSpecs } from '../../../../shared/git/paths/git-tracked-pathspecs'

import {
  type GitRuntimeOptions,
  gitOptionsForWorktree
} from '../../command-runner/git-runtime-options'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { invalidateGitReadCaches } from '../git-read-cache-invalidation'
import { bulkPathspecCommands, gitReportedPath, literalPathspec } from '../git-pathspec'
import { encodeGitPathspecs } from '../../../../shared/git/paths/git-pathspec-stdin'
import { redoWriteForDriveCheckoutSuspects } from '../drive-checkout/drive-checkout-suspect-writes'
import { guardTrackedRestore } from './tracked-restore-guard'

const DISCARD_WRITE = ['restore', '--worktree'] as const

export async function discardChanges(
  worktreePath: string,
  filePath: string,
  options: GitRuntimeOptions = {}
): Promise<void> {
  invalidateGitReadCaches()
  try {
    assertPathsWithinWorktree(worktreePath, [filePath])

    let tracked = false
    let emptyIndexEntry = false
    let trackedIndexEntries: TrackedIndexEntries | undefined
    try {
      const { stdout } = await gitExecFileAsync(
        [
          'ls-files',
          '--error-unmatch',
          '--stage',
          '-z',
          '--',
          literalPathspec(filePath, worktreePath, options)
        ],
        {
          ...gitOptionsForWorktree(worktreePath, options)
        }
      )
      tracked = true
      trackedIndexEntries = collectIndexEntries(stdout)
      emptyIndexEntry = trackedIndexEntries.emptyBlobPaths.has(
        gitReportedPath(filePath, worktreePath, options)
      )
    } catch {}

    const intentToAdd =
      emptyIndexEntry && (await listIntentToAddPaths(worktreePath, [filePath], options)).size > 0
    if (tracked && !intentToAdd) {
      const beforeStart = guardTrackedRestore(
        worktreePath,
        trackedIndexEntries?.nonGitlinkPaths ?? [],
        { requestedPaths: [filePath], untrackedPaths: [] },
        options
      )
      await gitExecFileAsync(
        ['restore', '--worktree', '--', literalPathspec(filePath, worktreePath, options)],
        {
          ...gitOptionsForWorktree(worktreePath, options),
          beforeStart
        }
      )
      await redoWriteForDriveCheckoutSuspects(worktreePath, [filePath], DISCARD_WRITE, options)
      return
    }

    await removeSafeUntrackedDiscardTarget(worktreePath, filePath, async (targetPath) => {
      if (intentToAdd) {
        await removeIntentToAddEntries(worktreePath, [targetPath], options)
      }
      await cleanUntrackedPaths(worktreePath, [targetPath], options)
    })
  } finally {
    invalidateGitReadCaches()
  }
}

// Intent-to-add entries record the empty blob (SHA-1 and SHA-256 repositories).
const EMPTY_BLOB_OBJECT_NAMES = new Set([
  'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
  '473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813'
])

type TrackedIndexEntries = {
  paths: string[]
  nonGitlinkPaths: Set<string>
  emptyBlobPaths: Set<string>
}

function collectIndexEntries(
  lsFilesStageOutput: string,
  entries: TrackedIndexEntries = {
    paths: [],
    nonGitlinkPaths: new Set(),
    emptyBlobPaths: new Set()
  }
): TrackedIndexEntries {
  // Iterate instead of spreading: tracked directories can exceed the JS argument limit.
  for (const record of lsFilesStageOutput.split('\0')) {
    const match = /^(\d+) ([0-9a-f]+) (\d)\t(.+)$/s.exec(record)
    if (!match) {
      continue
    }
    entries.paths.push(match[4])
    if (match[1] !== '160000') {
      entries.nonGitlinkPaths.add(match[4])
    }
    // Only stage-0 empty-blob entries can be intent-to-add; unmerged stages must hit restore.
    if (match[3] === '0' && EMPTY_BLOB_OBJECT_NAMES.has(match[2])) {
      entries.emptyBlobPaths.add(match[4])
    }
  }
  return entries
}

async function listTrackedIndexEntries(
  worktreePath: string,
  filePaths: readonly string[],
  options: GitRuntimeOptions
): Promise<TrackedIndexEntries> {
  const entries: TrackedIndexEntries = {
    paths: [],
    nonGitlinkPaths: new Set(),
    emptyBlobPaths: new Set()
  }
  const commands = bulkPathspecCommands(
    ['ls-files', '--stage', '-z', '--'],
    filePaths,
    worktreePath,
    options
  )
  for (const args of commands) {
    const { stdout } = await gitExecFileAsync(args, gitOptionsForWorktree(worktreePath, options))
    collectIndexEntries(stdout, entries)
  }
  return entries
}

/** `git add -N` paths count as tracked, but restoring their empty index entry blanks the new file. */
async function listIntentToAddPaths(
  worktreePath: string,
  filePaths: readonly string[],
  options: GitRuntimeOptions
): Promise<Set<string>> {
  // Worktree-to-index diffs report A only for intent-to-add entries. Without --no-renames, the
  // whole-worktree fallback can pair a moved tracked file with its intent-to-add copy as R.
  const diffArgs = [
    'diff',
    '--no-renames',
    '--name-only',
    '--relative',
    '-z',
    '--diff-filter=A',
    '--'
  ]
  const commands = bulkPathspecCommands(diffArgs, filePaths, worktreePath, options)
  // Keep one subprocess per discard: past one argv chunk, diff the whole worktree instead.
  const { stdout } = await gitExecFileAsync(
    commands.length === 1 ? commands[0] : diffArgs,
    gitOptionsForWorktree(worktreePath, options)
  )
  const reported = new Set(stdout.split('\0'))
  return new Set(
    filePaths.filter((filePath) => reported.has(gitReportedPath(filePath, worktreePath, options)))
  )
}

async function cleanUntrackedPaths(
  worktreePath: string,
  filePaths: readonly string[],
  options: GitRuntimeOptions = {}
): Promise<void> {
  // Git pathspecs avoid recursive deletion through symlinked parents; empty chunks must never invoke clean.
  const commands = bulkPathspecCommands(['clean', '-ffdx', '--'], filePaths, worktreePath, options)
  for (const args of commands) {
    await gitExecFileAsync(args, { ...gitOptionsForWorktree(worktreePath, options) })
  }
}

/** `rm --cached` drops the entry; `reset` would restore a staged-deleted HEAD version. */
async function removeIntentToAddEntries(
  worktreePath: string,
  filePaths: readonly string[],
  options: GitRuntimeOptions = {}
): Promise<void> {
  // Argv pathspecs: `rm --pathspec-from-file` rejects runs from a repository subdirectory.
  const commands = bulkPathspecCommands(
    ['rm', '--cached', '--quiet', '--'],
    filePaths,
    worktreePath,
    options
  )
  for (const args of commands) {
    await gitExecFileAsync(args, gitOptionsForWorktree(worktreePath, options))
  }
}

export async function bulkDiscardChanges(
  worktreePath: string,
  filePaths: string[],
  options: GitRuntimeOptions = {}
): Promise<void> {
  invalidateGitReadCaches()
  if (filePaths.length === 0) {
    return
  }

  try {
    assertPathsWithinWorktree(worktreePath, filePaths)

    const trackedEntries = await listTrackedIndexEntries(worktreePath, filePaths, options)
    const { trackedPaths, untrackedPaths } = partitionTrackedPathSpecs(
      filePaths,
      trackedEntries.paths
    )
    const intentToAddCandidates = trackedPaths.filter((filePath) =>
      trackedEntries.emptyBlobPaths.has(gitReportedPath(filePath, worktreePath, options))
    )
    const intentToAddPaths =
      intentToAddCandidates.length > 0
        ? await listIntentToAddPaths(worktreePath, intentToAddCandidates, options)
        : new Set<string>()
    const restorePaths = trackedPaths.filter((filePath) => !intentToAddPaths.has(filePath))
    const intentToAddGitPaths = new Set(
      [...intentToAddPaths].map((filePath) => gitReportedPath(filePath, worktreePath, options))
    )
    const beforeStart = guardTrackedRestore(
      worktreePath,
      [...trackedEntries.nonGitlinkPaths].filter((file) => !intentToAddGitPaths.has(file)),
      { requestedPaths: filePaths, untrackedPaths },
      options
    )
    await removeSafeUntrackedDiscardTargets(
      worktreePath,
      [...untrackedPaths, ...intentToAddPaths],
      async (targetPaths) => {
        await removeIntentToAddEntries(worktreePath, [...intentToAddPaths], options)
        await cleanUntrackedPaths(worktreePath, targetPaths, options)
      },
      async () => {
        if (restorePaths.length === 0) {
          return
        }
        await gitExecFileAsync(
          ['restore', '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul'],
          {
            ...gitOptionsForWorktree(worktreePath, options),
            beforeStart,
            stdin: encodeGitPathspecs(
              restorePaths.map((filePath) => literalPathspec(filePath, worktreePath, options))
            )
          }
        )
        await redoWriteForDriveCheckoutSuspects(worktreePath, restorePaths, DISCARD_WRITE, options)
      }
    )
  } finally {
    invalidateGitReadCaches()
  }
}

export function assertPathsWithinWorktree(
  worktreePath: string,
  filePaths: readonly string[]
): void {
  const resolvedWorktree = path.resolve(worktreePath)
  for (const filePath of filePaths) {
    if (!isWithinWorktree(path, resolvedWorktree, path.resolve(resolvedWorktree, filePath))) {
      throw new Error(`Path "${filePath}" resolves outside the worktree`)
    }
  }
}

export function isWithinWorktree(
  pathApi: Pick<typeof path, 'isAbsolute' | 'relative' | 'sep'>,
  resolvedWorktree: string,
  resolvedTarget: string
): boolean {
  const relativeTarget = pathApi.relative(resolvedWorktree, resolvedTarget)
  return !(
    relativeTarget === '' ||
    relativeTarget === '..' ||
    relativeTarget.startsWith(`..${pathApi.sep}`) ||
    pathApi.isAbsolute(relativeTarget)
  )
}
