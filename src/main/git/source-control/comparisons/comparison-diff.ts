import type { GitDiffResult } from '../../../../shared/git/diff/git-diff-compare-types'
import { stableInFlightKey } from '../../../../shared/concurrency/in-flight-promise-dedupe'
import type { GitRuntimeOptions } from '../../command-runner/git-runtime-options'
import { gitRuntimeOptionsKey } from '../git-runtime-options-cache-key'
import { gitDiffReadDedupe } from '../git-read-cache-invalidation'
import { buildDiffResult, emptyTextDiffResult } from '../diffs/diff-result'
import {
  blobConversion,
  readGitBlobAtOidPath,
  type GitBlobReadResult
} from '../diffs/git-blob-read'

type DiffFile = { filePath: string; oldPath?: string }
type BranchDiffArgs = DiffFile & { headOid: string; mergeBase: string }
type CommitDiffArgs = DiffFile & { commitOid: string; parentOid?: string | null }
type DiffComparison =
  | [kind: 'branchDiff', args: BranchDiffArgs]
  | [kind: 'commitDiff', args: CommitDiffArgs]

export async function getBranchDiff(
  worktreePath: string,
  args: BranchDiffArgs,
  options: GitRuntimeOptions = {}
): Promise<GitDiffResult> {
  return compareFile(worktreePath, options, 'branchDiff', args)
}

export async function getCommitDiff(
  worktreePath: string,
  args: CommitDiffArgs,
  options: GitRuntimeOptions = {}
): Promise<GitDiffResult> {
  return compareFile(worktreePath, options, 'commitDiff', args)
}

function compareFile(
  worktreePath: string,
  options: GitRuntimeOptions,
  ...comparison: DiffComparison
): Promise<GitDiffResult> {
  const [kind, args] = comparison
  return gitDiffReadDedupe.run(
    stableInFlightKey([
      kind,
      worktreePath,
      ...(kind === 'branchDiff'
        ? [args.headOid, args.mergeBase]
        : [args.commitOid, args.parentOid ?? null]),
      args.filePath,
      args.oldPath ?? null,
      ...gitRuntimeOptionsKey(options)
    ]),
    () => loadComparisonDiff(worktreePath, options, ...comparison)
  )
}

async function loadComparisonDiff(
  worktreePath: string,
  options: GitRuntimeOptions,
  ...[kind, args]: DiffComparison
): Promise<GitDiffResult> {
  try {
    const leftPath = args.oldPath ?? args.filePath
    const conversion = blobConversion(worktreePath, args.filePath, options)
    const leftConversion =
      leftPath === args.filePath ? conversion : blobConversion(worktreePath, leftPath, options)
    const readLeft = (oid: string) =>
      readGitBlobAtOidPath(worktreePath, oid, leftPath, options, leftConversion)
    const left =
      kind === 'branchDiff'
        ? readLeft(args.mergeBase)
        : args.parentOid
          ? readLeft(args.parentOid)
          : Promise.resolve<GitBlobReadResult>({ content: '', isBinary: false, exists: false })
    // Root commits have no parent blob. Other comparisons read both sides concurrently.
    const [leftBlob, rightBlob] = await Promise.all([
      left,
      readGitBlobAtOidPath(
        worktreePath,
        kind === 'branchDiff' ? args.headOid : args.commitOid,
        args.filePath,
        options,
        conversion
      )
    ])
    return buildDiffResult(
      leftBlob.content,
      rightBlob.content,
      leftBlob.isBinary,
      rightBlob.isBinary,
      args.filePath,
      leftBlob.tooLarge === true || rightBlob.tooLarge === true
    )
  } catch {
    return emptyTextDiffResult()
  }
}
