import { createQuickOpenExclusionMatcher, shouldIncludeQuickOpenPath } from './quick-open-filter'
import { composeQuickOpenText, NON_ASCII } from './composed-search-text'
import { quickOpenRecentCandidateSet } from './quick-open-recent-candidates'

export function quickOpenCandidateMatcher(
  candidates: Iterable<string>,
  { foldsUnicodeSpellings }: { foldsUnicodeSpellings: boolean }
): (path: string) => boolean {
  const exact = new Set(candidates)
  const composed = new Set(
    foldsUnicodeSpellings
      ? [...exact].filter((path) => NON_ASCII.test(path)).map((path) => path.normalize('NFC'))
      : []
  )
  if (composed.size === 0) {
    return (path) => exact.has(path)
  }
  return (path) => exact.has(path) || composed.has(composeQuickOpenText(path))
}

export function quickOpenListingPathFilter(
  excluded: readonly string[],
  candidatePaths?: readonly string[]
): (path: string) => boolean {
  const isCandidate =
    candidatePaths === undefined
      ? undefined
      : quickOpenCandidateMatcher(quickOpenRecentCandidateSet(candidatePaths), {
          foldsUnicodeSpellings: process.platform === 'darwin'
        })
  if (!isCandidate && excluded.length === 0) {
    return shouldIncludeQuickOpenPath
  }
  const isExcluded = createQuickOpenExclusionMatcher(excluded)
  return (path) =>
    (!isCandidate || isCandidate(path)) && shouldIncludeQuickOpenPath(path) && !isExcluded(path)
}
