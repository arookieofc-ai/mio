import { formatLocalDay } from '../../../../shared/text/format-local-day'

import type { ClaudeUsageDailyPoint } from '../../../../shared/agent-usage/analytics/claude-usage-types'
import type { UsageDailyMetrics } from '../../../../shared/agent-usage/analytics/usage-analytics-types'
import type {
  UsageOverviewDailyPoint,
  UsageOverviewInput,
  UsageOverviewMetricDay
} from './usage-overview-types'
import { sumFullyReported } from './usage-multi-metric-model'

export function getClaudeDailyTotal(entry: ClaudeUsageDailyPoint): number {
  return entry.inputTokens + entry.outputTokens + entry.cacheReadTokens + entry.cacheWriteTokens
}

export function getUsageIntensity(totalTokens: number, maxTokens: number): 0 | 1 | 2 | 3 | 4 {
  if (totalTokens <= 0 || maxTokens <= 0) {
    return 0
  }
  const ratio = totalTokens / maxTokens
  if (ratio <= 0.25) {
    return 1
  }
  if (ratio <= 0.5) {
    return 2
  }
  if (ratio <= 0.75) {
    return 3
  }
  return 4
}

export function countActiveDays(days: string[]): number {
  return new Set(days).size
}

function emptyDailyTotals(day: string): Omit<UsageOverviewDailyPoint, 'intensity'> {
  return {
    day,
    totalTokens: 0,
    claudeTokens: 0,
    codexTokens: 0,
    openCodeTokens: 0,
    museTokens: 0
  }
}

export function buildDailyOverview(input: UsageOverviewInput): UsageOverviewMetricDay[] {
  const byDay = new Map<string, Omit<UsageOverviewMetricDay, 'intensity'>>()
  function add(
    entry: UsageDailyMetrics,
    provider: 'claudeTokens' | 'codexTokens' | 'openCodeTokens' | 'museTokens',
    tokens: number,
    cached: number
  ): void {
    const current = byDay.get(entry.day) ?? {
      ...emptyDailyTotals(entry.day),
      cachedTokens: 0,
      activityCount: 0,
      estimatedCostUsd: 0
    }
    current.totalTokens += tokens
    current[provider] += tokens
    current.cachedTokens = sumFullyReported([current.cachedTokens, cached])
    current.activityCount = sumFullyReported([current.activityCount, entry.activityCount ?? null])
    current.estimatedCostUsd = sumFullyReported([
      current.estimatedCostUsd,
      entry.hasUnpricedModels ? null : (entry.estimatedCostUsd ?? null)
    ])
    byDay.set(entry.day, current)
  }
  for (const entry of input.claude.daily) {
    add(
      entry,
      'claudeTokens',
      getClaudeDailyTotal(entry),
      entry.cacheReadTokens + entry.cacheWriteTokens
    )
  }
  for (const entry of input.codex.daily) {
    add(entry, 'codexTokens', entry.totalTokens, entry.cachedInputTokens)
  }
  for (const entry of input.opencode.daily) {
    add(entry, 'openCodeTokens', entry.totalTokens, entry.cachedInputTokens)
  }
  for (const entry of input.muse.daily) {
    add(entry, 'museTokens', entry.totalTokens, entry.cachedInputTokens)
  }

  let maxTokens = 0
  // Iterate large histories instead of exceeding V8’s Math.max spread-argument limit.
  for (const entry of byDay.values()) {
    maxTokens = Math.max(maxTokens, entry.totalTokens)
  }
  return [...byDay.values()]
    .sort((left, right) => left.day.localeCompare(right.day))
    .map((entry) => ({
      ...entry,
      intensity: getUsageIntensity(entry.totalTokens, maxTokens)
    }))
}

export { formatLocalDay }

export function getRecentUsageDays(
  daily: UsageOverviewDailyPoint[],
  dayCount: number,
  anchorDate = new Date()
): UsageOverviewDailyPoint[] {
  const byDay = new Map(daily.map((entry) => [entry.day, entry]))
  const count = Math.max(1, Math.floor(dayCount))
  const end = new Date(anchorDate)
  end.setHours(0, 0, 0, 0)

  const result: UsageOverviewDailyPoint[] = []
  for (let offset = count - 1; offset >= 0; offset--) {
    const date = new Date(end)
    date.setDate(end.getDate() - offset)
    const day = formatLocalDay(date)
    result.push(byDay.get(day) ?? { ...emptyDailyTotals(day), intensity: 0 })
  }
  return result
}
