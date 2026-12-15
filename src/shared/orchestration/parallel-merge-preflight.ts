export type WorkerPathClaim = {
  workerId: string
  paths: readonly string[]
}

export type OwnedPathOverlap = {
  workerA: string
  workerB: string
  pathA: string
  pathB: string
}

export type MergeTreeBranchConflict = {
  branchA: string
  branchB: string
  conflictPaths: string[]
  error?: string
}

export type ParallelMergePreflightResult = {
  hasConflicts: boolean
  pathOverlaps: OwnedPathOverlap[]
  mergeConflicts: MergeTreeBranchConflict[]
}

export const COORDINATOR_PARALLEL_OWNERSHIP_RULE =
  'Parallel worker isolation: before dispatching sibling branches in parallel, assign each worker disjoint ownedPaths (no shared files or parent/child directories) and verify branch pairs have no merge conflicts before combining results.'

function normalizeOwnershipPath(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
}

function pathsOverlap(left: string, right: string): boolean {
  if (!left || !right) {
    return false
  }
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`)
}

/** Detect overlapping file/directory ownership claims across distinct parallel workers. */
export function detectOwnedPathOverlaps(claims: readonly WorkerPathClaim[]): OwnedPathOverlap[] {
  const normalized = claims.map((claim) => ({
    workerId: claim.workerId.trim(),
    paths: [...new Set(claim.paths.map(normalizeOwnershipPath).filter(Boolean))]
  }))
  const overlaps: OwnedPathOverlap[] = []
  const seen = new Set<string>()

  for (let i = 0; i < normalized.length; i += 1) {
    const left = normalized[i]
    for (let j = i + 1; j < normalized.length; j += 1) {
      const right = normalized[j]
      if (!left.workerId || !right.workerId || left.workerId === right.workerId) {
        continue
      }
      for (const pathA of left.paths) {
        for (const pathB of right.paths) {
          if (!pathsOverlap(pathA, pathB)) {
            continue
          }
          const key = `${left.workerId}\0${right.workerId}\0${pathA}\0${pathB}`
          if (!seen.has(key)) {
            seen.add(key)
            overlaps.push({ workerA: left.workerId, workerB: right.workerId, pathA, pathB })
          }
        }
      }
    }
  }
  return overlaps
}

const HEX_OID_RE = /^[0-9a-f]{40,64}$/i
const CONFLICT_IN_RE = /Merge conflict in (.+)$/i

/** Parse `git merge-tree --write-tree --name-only` stdout and exit code into conflicted paths. */
export function parseMergeTreeOutput(
  stdout: string,
  exitCode: number
): { clean: boolean; conflictPaths: string[] } {
  if (exitCode === 0) {
    return { clean: true, conflictPaths: [] }
  }
  const lines = stdout.replace(/\r\n/g, '\n').split('\n')
  const paths = new Set<string>()
  let sawOid = false
  let inPathBlock = false

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!sawOid && HEX_OID_RE.test(trimmed)) {
      sawOid = true
      inPathBlock = true
      continue
    }
    if (inPathBlock) {
      if (!trimmed) {
        inPathBlock = false
        continue
      }
      if (!trimmed.startsWith('CONFLICT ') && !trimmed.startsWith('Auto-merging ')) {
        paths.add(normalizeOwnershipPath(trimmed))
        continue
      }
      inPathBlock = false
    }
    const conflictMatch = CONFLICT_IN_RE.exec(trimmed)
    if (conflictMatch?.[1]) {
      paths.add(normalizeOwnershipPath(conflictMatch[1]))
    }
  }

  return { clean: false, conflictPaths: [...paths].filter(Boolean) }
}
