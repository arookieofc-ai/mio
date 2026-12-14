import type { Repo } from '../../../../../../shared/repository/repo-types'
import { EMPTY_ATTENTION_MAP } from '../../../../../../shared/sidebar-list/sorting/smart-attention-scan'
import {
  buildWorktreeComparator,
  effectiveRecentActivity
} from '../../../../../../shared/sidebar-list/sorting/smart-sort'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getActivityReplacements } from './compute-visible-worktrees'

type RecentOrder = { rows: Worktree[]; sorted: Worktree[]; now: number }

function refreshRecentOrder(
  previous: RecentOrder,
  rows: Worktree[],
  now: number,
  compare: (left: Worktree, right: Worktree) => number
) {
  const updates = getActivityReplacements(previous.rows, rows)
  if (!updates) {
    return undefined
  }
  const unchanged: Worktree[] = []
  const moved: Worktree[] = []
  for (const prior of previous.sorted) {
    const row = updates.get(prior) ?? prior
    if (!Number.isFinite(prior.lastActivityAt) || !Number.isFinite(row.lastActivityAt)) {
      return undefined
    }
    if (effectiveRecentActivity(prior, previous.now) !== effectiveRecentActivity(row, now)) {
      moved.push(row)
    } else {
      unchanged.push(row)
    }
  }
  if (!moved.length) {
    return unchanged
  }
  moved.sort(compare)
  const sorted: Worktree[] = []
  let index = 0
  for (const row of unchanged) {
    while (index < moved.length && compare(moved[index], row) < 0) {
      sorted.push(moved[index++])
    }
    sorted.push(row)
  }
  while (index < moved.length) {
    sorted.push(moved[index++])
  }
  return sorted
}

export function createRecentWorktreeOrder(repoMap: Map<string, Repo>) {
  let previous: RecentOrder | undefined
  return (rows: Worktree[], now: number) => {
    const compare = buildWorktreeComparator('recent', repoMap, now, EMPTY_ATTENTION_MAP)
    const refreshed = previous && refreshRecentOrder(previous, rows, now, compare)
    const sorted = refreshed ?? rows.filter((row) => !row.isArchived).sort(compare)
    previous = { rows, sorted, now }
    return sorted
  }
}
