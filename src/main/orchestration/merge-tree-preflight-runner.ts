import { runProcess } from '@mio/process-host'
import {
  detectOwnedPathOverlaps,
  parseMergeTreeOutput,
  type MergeTreeBranchConflict,
  type ParallelMergePreflightResult,
  type WorkerPathClaim
} from '../../shared/orchestration/parallel-merge-preflight'

const MAX_PREFLIGHT_BRANCHES = 8
const DEFAULT_MERGE_TREE_TIMEOUT_MS = 15_000

async function checkBranchPairConflict(
  workdir: string,
  branchA: string,
  branchB: string,
  timeoutMs: number
): Promise<MergeTreeBranchConflict | null> {
  const result = await runProcess({
    program: 'git',
    args: ['merge-tree', '--write-tree', '--name-only', branchA, branchB],
    cwd: workdir,
    timeoutMs
  })
  if (result.code === 0) {
    return null
  }
  const parsed = parseMergeTreeOutput(result.stdout ?? '', result.code ?? 1)
  if (parsed.conflictPaths.length > 0) {
    return { branchA, branchB, conflictPaths: parsed.conflictPaths }
  }
  const stderr = (result.stderr ?? '').trim()
  return {
    branchA,
    branchB,
    conflictPaths: [],
    error: stderr || `git merge-tree exited with code ${result.code ?? 'unknown'}`
  }
}

/** Read-only multi-worker preflight: checks disjoint path claims and pairwise git merge-tree conflicts. */
export async function runParallelMergePreflight(request: {
  workdir: string
  branches?: readonly string[]
  ownedPathClaims?: readonly WorkerPathClaim[]
  timeoutMs?: number
}): Promise<ParallelMergePreflightResult> {
  const pathOverlaps = detectOwnedPathOverlaps(request.ownedPathClaims ?? [])
  const uniqueBranches = [
    ...new Set((request.branches ?? []).map((item) => item.trim()).filter(Boolean))
  ].slice(0, MAX_PREFLIGHT_BRANCHES)
  const timeoutMs = request.timeoutMs ?? DEFAULT_MERGE_TREE_TIMEOUT_MS

  const pairChecks: Promise<MergeTreeBranchConflict | null>[] = []
  for (let i = 0; i < uniqueBranches.length; i += 1) {
    for (let j = i + 1; j < uniqueBranches.length; j += 1) {
      pairChecks.push(
        checkBranchPairConflict(request.workdir, uniqueBranches[i], uniqueBranches[j], timeoutMs)
      )
    }
  }

  const pairResults = await Promise.all(pairChecks)
  const mergeConflicts = pairResults.filter(
    (entry): entry is MergeTreeBranchConflict => entry !== null
  )

  return {
    hasConflicts: pathOverlaps.length > 0 || mergeConflicts.length > 0,
    pathOverlaps,
    mergeConflicts
  }
}
