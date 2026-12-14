import type { UsageOverviewInput } from './usage-overview-types'
import type { UsageMultiMetricDayInput } from './usage-multi-metric-model'

export type UsageMultiMetricSources = Pick<
  UsageOverviewInput,
  'claude' | 'codex' | 'opencode' | 'muse'
>

export type UsageMultiMetricDays = {
  days: UsageMultiMetricDayInput[]
  hasSessionDays: boolean
  hasCostDays: boolean
}

type DayTotals = {
  totalTokens: number
  cachedTokens: number
}

const DEFAULT_DAY_LIMIT = 30

function addDay(
  byDay: Map<string, DayTotals>,
  day: string,
  totalTokens: number,
  cachedTokens: number
): void {
  const current = byDay.get(day) ?? { totalTokens: 0, cachedTokens: 0 }
  current.totalTokens += Number.isFinite(totalTokens) ? totalTokens : 0
  current.cachedTokens += Number.isFinite(cachedTokens) ? cachedTokens : 0
  byDay.set(day, current)
}

/**
 * Why: provider snapshots only carry cost and session counts for the whole scan range,
 * so per-day values stay null instead of being prorated into invented numbers.
 */
export function buildUsageMultiMetricDays(
  sources: UsageMultiMetricSources,
  range: { startDay: string | null; endDay: string | null } = { startDay: null, endDay: null },
  limit: number = DEFAULT_DAY_LIMIT
): UsageMultiMetricDays {
  const byDay = new Map<string, DayTotals>()
  for (const entry of sources.claude.daily) {
    addDay(
      byDay,
      entry.day,
      entry.inputTokens + entry.outputTokens + entry.cacheReadTokens + entry.cacheWriteTokens,
      entry.cacheReadTokens + entry.cacheWriteTokens
    )
  }
  for (const provider of [sources.codex, sources.opencode, sources.muse]) {
    for (const entry of provider.daily) {
      addDay(byDay, entry.day, entry.totalTokens, entry.cachedInputTokens)
    }
  }
  const { startDay, endDay } = range
  const days = [...byDay.entries()]
    .filter(
      ([day]) => (!startDay || day >= startDay) && (!endDay || day <= endDay) && startDay !== endDay
    )
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-Math.max(1, limit))
    .map(([day, totals]) => ({
      day,
      totalTokens: totals.totalTokens,
      cachedTokens: totals.cachedTokens,
      activeSessions: null,
      estimatedCostUsd: null
    }))
  return {
    days,
    hasSessionDays: false,
    hasCostDays: false
  }
}
