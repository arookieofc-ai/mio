import {
  formatUsageUtcDay,
  parseUsageUtcDay,
  type UsageChartBucket
} from './usage-daily-chart-projection'

export type UsageDailyPriorBucket = {
  /** Per-series totals aligned with the chart's series order. */
  values: number[]
  /** Same alignment, but with each series' tooltip measure (which can differ from its drawn part). */
  tooltipValues: number[]
  total: number
  startDay: string
  endDay: string
}

const DAY_MS = 86_400_000

function shiftDay(day: string, deltaDays: number): string | null {
  const time = parseUsageUtcDay(day)
  if (time === null) {
    return null
  }
  return formatUsageUtcDay(time + deltaDays * DAY_MS)
}

/**
 * Why: the prior period is the same calendar span immediately before the displayed buckets.
 * A bucket whose exact shifted day or week has no recorded entry is skipped instead of drawn
 * as zero, so a gap never turns into a fabricated bridge.
 */
export function buildPriorBucketValues<T extends { day: string }>(
  allBuckets: readonly UsageChartBucket<T>[],
  displayedBuckets: readonly UsageChartBucket<T>[],
  readValues: (entry: T) => readonly number[],
  readTooltipValues: (entry: T) => readonly number[] = readValues
): Map<string, UsageDailyPriorBucket> {
  const result = new Map<string, UsageDailyPriorBucket>()
  if (displayedBuckets.length === 0 || allBuckets.length === 0) {
    return result
  }
  const firstMs = parseUsageUtcDay(displayedBuckets[0].startDay)
  const lastMs = parseUsageUtcDay(displayedBuckets.at(-1)!.endDay)
  if (firstMs === null || lastMs === null) {
    return result
  }
  const spanDays = Math.round((lastMs - firstMs) / DAY_MS) + 1
  if (spanDays <= 0) {
    return result
  }
  const byStart = new Map(allBuckets.map((bucket) => [bucket.startDay, bucket]))
  for (const bucket of displayedBuckets) {
    const priorStart = shiftDay(bucket.startDay, -spanDays)
    if (!priorStart) {
      continue
    }
    const prior = byStart.get(priorStart)
    if (!prior || prior.entries.length === 0) {
      continue
    }
    const values: number[] = []
    const tooltipValues: number[] = []
    for (const entry of prior.entries) {
      const entryValues = readValues(entry)
      for (let index = 0; index < entryValues.length; index++) {
        const value = entryValues[index]
        values[index] = (values[index] ?? 0) + (Number.isFinite(value) && value > 0 ? value : 0)
      }
      const entryTooltipValues = readTooltipValues(entry)
      for (let index = 0; index < entryTooltipValues.length; index++) {
        const value = entryTooltipValues[index]
        tooltipValues[index] =
          (tooltipValues[index] ?? 0) + (Number.isFinite(value) && value > 0 ? value : 0)
      }
    }
    const total = values.reduce((sum, value) => sum + value, 0)
    if (total > 0) {
      result.set(bucket.key, {
        values,
        tooltipValues,
        total,
        startDay: prior.startDay,
        endDay: prior.endDay
      })
    }
  }
  return result
}
