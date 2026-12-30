import {
  getPreparedQuickOpenFiles,
  NON_ASCII,
  rankQuickOpenFiles,
  QUICK_OPEN_RESULT_LIMIT
} from '../../../../../shared/quick-open/quick-open-path-search'
import { QUICK_OPEN_EXACT_PATH_SCORE } from '../../../../../shared/quick-open/quick-open-exact-path'

type ListedPaths = {
  recent?: ListedHistory
  exact: ReadonlySet<string>
  /** Null when the listing's host keeps both spellings apart; unset until a history entry needs it. */
  composed?: ReadonlyMap<string, string> | null
}

// One listing serves every keystroke; rebuilding its membership set per query scanned it all again.
const listedPaths = new WeakMap<readonly string[], ListedPaths>()

function composedListing(files: readonly string[]): ReadonlyMap<string, string> {
  const composed = new Map<string, string>()
  for (const file of files) {
    if (NON_ASCII.test(file)) {
      const key = file.normalize('NFC')
      if (!composed.has(key)) {
        composed.set(key, file)
      }
    }
  }
  return composed
}

type ListedHistory = {
  history: readonly string[]
  eligible: readonly string[]
  recency: ReadonlyMap<string, number>
}

/** The listed spelling of each history entry, newest first. */
function listedHistoryPaths(
  files: readonly string[],
  history: readonly string[],
  hostFoldsUnicodeSpellings: () => boolean
): ListedHistory {
  let listed = listedPaths.get(files)
  if (!listed) {
    listed = { exact: new Set(files) }
    listedPaths.set(files, listed)
  }
  if (listed.recent?.history === history) {
    return listed.recent
  }
  const found = new Set<string>()
  for (const path of history) {
    if (listed.exact.has(path)) {
      found.add(path)
    } else if (NON_ASCII.test(path)) {
      // A listing comes from one host, so its spelling rule is read once per listing, not per query.
      if (listed.composed === undefined) {
        listed.composed = hostFoldsUnicodeSpellings() ? composedListing(files) : null
      }
      const match = listed.composed?.get(path.normalize('NFC'))
      if (match !== undefined) {
        found.add(match)
      }
    }
  }
  const eligible = [...found]
  const recency = new Map(eligible.map((path, index) => [path, index]))
  listed.recent = { history, eligible, recency }
  return listed.recent
}

export function rankQuickOpenFilesWithHistory(
  query: string,
  files: readonly string[],
  history: readonly string[],
  hostFoldsUnicodeSpellings: () => boolean
): { path: string; score: number }[] {
  if (!history.length) {
    return rankQuickOpenFiles(query, getPreparedQuickOpenFiles(files))
  }
  const { eligible, recency } = listedHistoryPaths(files, history, hostFoldsUnicodeSpellings)
  const recent = query
    ? rankQuickOpenFiles(query, getPreparedQuickOpenFiles(eligible), eligible.length)
    : eligible.map((path) => ({ path, score: 0 }))
  if (!recent.length) {
    return rankQuickOpenFiles(query, getPreparedQuickOpenFiles(files))
  }
  if (query) {
    recent.sort((left, right) => (recency.get(left.path) ?? 0) - (recency.get(right.path) ?? 0))
  }
  const ranked = rankQuickOpenFiles(query, getPreparedQuickOpenFiles(files))
  const first = ranked[0]
  const promoted =
    /[\\/]/.test(query) && first?.score === QUICK_OPEN_EXACT_PATH_SCORE
      ? [first, ...recent.filter((item) => item.path !== first.path)]
      : recent
  if (promoted.length >= QUICK_OPEN_RESULT_LIMIT) {
    return promoted.slice(0, QUICK_OPEN_RESULT_LIMIT)
  }
  const promotedPaths = new Set(promoted.map((item) => item.path))
  return [...promoted, ...ranked.filter((item) => !promotedPaths.has(item.path))].slice(
    0,
    QUICK_OPEN_RESULT_LIMIT
  )
}
