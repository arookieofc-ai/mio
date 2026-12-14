import type { GitCapabilityCache } from '../commands/git-capability-cache'
import type { GitBranchCleanupExec } from './git-branch-cleanup'
import { isUnsupportedMergeTreeWriteTreeError } from './git-merge-tree-capability'

export async function readOptionalGitStdout(
  runGit: GitBranchCleanupExec,
  argv: string[],
  options?: { stdin?: string }
): Promise<string | null> {
  try {
    const { stdout } = await runGit(argv, options)
    return stdout.trim() || null
  } catch {
    return null
  }
}

export async function readOptionalGitRawStdout(
  runGit: GitBranchCleanupExec,
  argv: string[]
): Promise<string | null> {
  try {
    const { stdout } = await runGit(argv)
    return stdout || null
  } catch {
    return null
  }
}

/** `merge-tree --write-tree` exits 1 on a conflict after printing the merged tree's ID first. */
function printedMergedTreeId(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('stdout' in error)) {
    return false
  }
  const firstLine = typeof error.stdout === 'string' ? error.stdout.split('\n', 1)[0].trim() : ''
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(firstLine)
}

export async function branchMergesWithoutTreeChanges(
  runGit: GitBranchCleanupExec,
  targetOid: string,
  branchRef: string,
  capabilities: GitCapabilityCache
): Promise<boolean> {
  const args = ['merge-tree', '--write-tree', targetOid, branchRef]
  const readMergedTree = async (): Promise<string | null> => {
    try {
      return await capabilities.runWithFallback(
        'merge-tree-write-tree',
        async () => {
          // Why only once supported: an old Git still gets the folder, and Git < 2.35 can't prune a leftover.
          const discardWrittenObjects = capabilities.isKnownSupported('merge-tree-write-tree')
          try {
            return (await runGit(args, { discardWrittenObjects })).stdout.trim() || null
          } catch (error) {
            // Why: a conflict still proves --write-tree ran; returning lets the cache record it.
            if (printedMergedTreeId(error)) {
              return null
            }
            throw error
          }
        },
        async () => null,
        isUnsupportedMergeTreeWriteTreeError
      )
    } catch {
      return null
    }
  }
  const mergedTree = await readMergedTree()
  if (!mergedTree) {
    return false
  }
  const targetTree = await readOptionalGitStdout(runGit, [
    'rev-parse',
    '--verify',
    '--quiet',
    `${targetOid}^{tree}`
  ])
  return Boolean(mergedTree && targetTree && mergedTree.split(/\r?\n/)[0] === targetTree)
}

export async function branchOnlyCommitsArePatchEquivalent(
  runGit: GitBranchCleanupExec,
  targetOid: string,
  branchRef: string
): Promise<boolean> {
  const stdout = await readOptionalGitStdout(runGit, ['cherry', targetOid, branchRef])
  if (stdout === null) {
    return false
  }
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  return lines.every((line) => line.startsWith('-'))
}

function parsePatchId(stdout: string | null): string | null {
  const line = stdout
    ?.split(/\r?\n/)
    .map((candidate) => candidate.trim())
    .find(Boolean)
  const patchId = line?.split(/\s+/)[0]
  return patchId || null
}

async function computeStablePatchId(
  runGit: GitBranchCleanupExec,
  patchText: string | null
): Promise<string | null> {
  if (!patchText) {
    return null
  }
  return parsePatchId(
    await readOptionalGitStdout(runGit, ['patch-id', '--stable'], { stdin: patchText })
  )
}

function sortedFileSet(lines: string[]): string {
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .sort()
    .join('\n')
}

const SQUASH_PATCH_SCAN_LIMIT = 200

/** Patch IDs hash file names, so only commits touching exactly the branch's files can match; null past the scan limit. */
async function listSquashCandidateCommits(
  runGit: GitBranchCleanupExec,
  targetOid: string,
  mergeBase: string,
  branchChangedFiles: string
): Promise<string[] | null> {
  const listing = await readOptionalGitStdout(runGit, [
    'log',
    '--no-show-signature',
    '--format=%x00%H %P',
    '--name-only',
    '--no-renames',
    '--ancestry-path',
    `--max-count=${SQUASH_PATCH_SCAN_LIMIT + 1}`,
    `${mergeBase}..${targetOid}`
  ])
  const entries = listing?.split('\0').filter((entry) => entry.trim()) ?? []
  if (entries.length === 0 || entries.length > SQUASH_PATCH_SCAN_LIMIT) {
    return null
  }
  const branchFiles = sortedFileSet(branchChangedFiles.split(/\r?\n/))
  return entries.flatMap((entry) => {
    const [header = '', ...files] = entry.split(/\r?\n/)
    const [commitOid, ...parents] = header.trim().split(' ')
    // `log` lists no files for merges, so they stay candidates.
    return commitOid && (parents.length > 1 || sortedFileSet(files) === branchFiles)
      ? [commitOid]
      : []
  })
}

export async function branchNetPatchMatchesTargetSquashCommit(
  runGit: GitBranchCleanupExec,
  targetOid: string,
  branchRef: string,
  mergeBase: string,
  branchChangedFiles: string,
  capabilities: GitCapabilityCache
): Promise<boolean> {
  const commits = await listSquashCandidateCommits(runGit, targetOid, mergeBase, branchChangedFiles)
  if (!commits?.length) {
    return false
  }
  const branchPatchId = await computeStablePatchId(
    runGit,
    await readOptionalGitRawStdout(runGit, ['diff', mergeBase, branchRef])
  )
  if (!branchPatchId) {
    return false
  }

  for (const commitOid of commits) {
    const showArgs = ['show', '--no-show-signature', '--format=', commitOid]
    const patch = await readOptionalGitRawStdout(runGit, showArgs)
    const commitPatchId = await computeStablePatchId(runGit, patch)
    // Why: a matching patch-id identifies a possible squash commit, but the
    // tree merge proves the branch contributes no additional changes there.
    if (
      commitPatchId === branchPatchId &&
      (await branchMergesWithoutTreeChanges(runGit, commitOid, branchRef, capabilities))
    ) {
      return true
    }
  }
  return false
}
