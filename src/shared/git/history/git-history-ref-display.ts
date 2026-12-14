import { splitRemoteBranchName } from '../remotes/git-remote-branch-name'
import type { GitHistoryItemRef } from './git-history-types'

type DedupeRemoteTrackingRefsOptions = {
  preserveRefIds?: ReadonlySet<string> | readonly string[]
}

// Hide remote/local duplicate pills only on the same commit; divergent branches remain visible.
export function dedupeRemoteTrackingRefs(
  refs: readonly GitHistoryItemRef[],
  options: DedupeRemoteTrackingRefsOptions = {}
): GitHistoryItemRef[] {
  const localBranchNames = new Set(
    refs.filter((ref) => ref.category === 'branches').map((ref) => ref.name)
  )
  if (localBranchNames.size === 0) {
    return [...refs]
  }
  const preserveRefIds = new Set(options.preserveRefIds ?? [])
  const matchingRemoteCounts = new Map<string, number>()
  for (const ref of refs) {
    if (ref.category === 'remote branches') {
      const branch = matchingLocalBranchName(ref, localBranchNames)
      if (branch !== null) {
        matchingRemoteCounts.set(branch, (matchingRemoteCounts.get(branch) ?? 0) + 1)
      }
    }
  }
  return refs.filter((ref) => {
    if (ref.category !== 'remote branches') {
      return true
    }
    if (preserveRefIds.has(ref.id)) {
      return true
    }
    const branch = matchingLocalBranchName(ref, localBranchNames)
    // Without configured upstream identity, multiple matching remotes remain distinct context.
    return branch === null || matchingRemoteCounts.get(branch) !== 1
  })
}

function matchingLocalBranchName(
  ref: GitHistoryItemRef,
  localBranchNames: ReadonlySet<string>
): string | null {
  // Without configured remotes, foo/bar/main ambiguously splits as foo + bar/main or foo/bar + main.
  const refName = ref.name
  if (refName.split('/').length > 2) {
    return null
  }
  const split = splitRemoteBranchName(ref.name)
  return split && localBranchNames.has(split.branchName) ? split.branchName : null
}
