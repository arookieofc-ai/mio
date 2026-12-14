import { createQuickOpenExclusionMatcher, shouldIncludeQuickOpenPath } from './quick-open-filter'
import { quickOpenRecentCandidateSet } from './quick-open-recent-candidates'

export function quickOpenListingPathFilter(
  excluded: readonly string[],
  candidatePaths?: readonly string[]
): (path: string) => boolean {
  const candidates =
    candidatePaths === undefined ? undefined : quickOpenRecentCandidateSet(candidatePaths)
  if (!candidates && excluded.length === 0) {
    return shouldIncludeQuickOpenPath
  }
  const isExcluded = createQuickOpenExclusionMatcher(excluded)
  return (path) =>
    (!candidates || candidates.has(path)) && shouldIncludeQuickOpenPath(path) && !isExcluded(path)
}
