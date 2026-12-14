import {
  getPreparedQuickOpenFiles,
  rankQuickOpenFiles,
  QUICK_OPEN_RESULT_LIMIT
} from '../../../../../shared/quick-open/quick-open-path-search'

type ListedHistory = {
  history: readonly string[]
  eligible: readonly string[]
  recency: ReadonlyMap<string, number>
}

const listedHistory = new WeakMap<readonly string[], ListedHistory>()

function getListedHistory(files: readonly string[], history: readonly string[]): ListedHistory {
  const cached = listedHistory.get(files)
  if (cached?.history === history) {
    return cached
  }
  const known = new Set(cached?.history)
  const missing = new Set(history.filter((path) => !known.has(path)))
  if (missing.size === 1) {
    const [path] = missing
    if (files.includes(path)) {
      missing.clear()
    }
  } else if (missing.size) {
    for (const path of files) {
      if (missing.delete(path) && missing.size === 0) {
        break
      }
    }
  }
  const eligible = history.filter((path) =>
    known.has(path) ? cached?.recency.has(path) : !missing.has(path)
  )
  const recency = new Map(eligible.map((path, index) => [path, index]))
  const listed = { history, eligible, recency }
  listedHistory.set(files, listed)
  return listed
}

export function rankQuickOpenFilesWithHistory(
  query: string,
  files: readonly string[],
  history: readonly string[]
): { path: string; score: number }[] {
  if (!history.length) {
    return rankQuickOpenFiles(query, getPreparedQuickOpenFiles(files))
  }
  const { eligible, recency } = getListedHistory(files, history)
  const recent = query
    ? rankQuickOpenFiles(query, getPreparedQuickOpenFiles(eligible), eligible.length)
    : eligible.map((path) => ({ path, score: 0 }))
  if (!recent.length) {
    return rankQuickOpenFiles(query, getPreparedQuickOpenFiles(files))
  }
  if (query || recency.size !== eligible.length) {
    recent.sort((left, right) => recency.get(left.path)! - recency.get(right.path)!)
  }
  if (recent.length >= QUICK_OPEN_RESULT_LIMIT) {
    return recent.slice(0, QUICK_OPEN_RESULT_LIMIT)
  }
  const recentPaths = new Set(recent.map((item) => item.path))
  return [
    ...recent,
    ...rankQuickOpenFiles(query, getPreparedQuickOpenFiles(files)).filter(
      (item) => !recentPaths.has(item.path)
    )
  ].slice(0, QUICK_OPEN_RESULT_LIMIT)
}
