export type UsageMultiMetricKey = 'total' | 'cached' | 'sessions' | 'cost'

export type UsageMultiMetricDayInput = {
  day: string
  totalTokens: number
  cachedTokens: number | null
  activeSessions: number | null
  estimatedCostUsd: number | null
}

export type UsageMultiMetricRawValues = {
  total: number
  cached: number | null
  sessions: number | null
  cost: number | null
}

export type UsageMultiMetricPoint = {
  day: string
  index: number
  raw: UsageMultiMetricRawValues
  normalized: Record<UsageMultiMetricKey, number | null>
}

export type UsageMultiMetricSeries = {
  key: UsageMultiMetricKey
  points: (number | null)[]
  available: boolean
  hasNonZero: boolean
  max: number
  min: number
}

export type UsageMultiMetricProjection = {
  days: string[]
  points: UsageMultiMetricPoint[]
  series: UsageMultiMetricSeries[]
  visibleKeys: UsageMultiMetricKey[]
  isEmpty: boolean
}

export const USAGE_MULTI_METRIC_ORDER: UsageMultiMetricKey[] = [
  'total',
  'cached',
  'sessions',
  'cost'
]

function safeCount(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null
  }
  return value
}

/** Why: a missing cost or session count must stay null; zero would claim the day was measured. */
function safeMetricValue(value: number | null | undefined): number | null {
  const safe = safeCount(value)
  return safe !== null && safe > 0 ? safe : null
}

function rawValues(entry: UsageMultiMetricDayInput): UsageMultiMetricRawValues {
  return {
    total: safeCount(entry.totalTokens) ?? 0,
    cached: safeCount(entry.cachedTokens),
    sessions: safeCount(entry.activeSessions),
    cost: safeMetricValue(entry.estimatedCostUsd)
  }
}

function buildSeries(
  key: UsageMultiMetricKey,
  points: UsageMultiMetricPoint[]
): UsageMultiMetricSeries {
  const raw = points.map((point) => point.raw[key])
  const present = raw.filter((value): value is number => value !== null)
  const max = present.length > 0 ? Math.max(...present) : 0
  const min = present.length > 0 ? Math.min(...present) : 0
  const span = max - min
  return {
    key,
    points: raw.map((value) => {
      if (value === null) {
        return null
      }
      // Why: a flat non-zero series has no span; the midline keeps it visible without dividing by zero.
      return span > 0 ? (value - min) / span : 0.5
    }),
    available: present.length > 0,
    hasNonZero: present.some((value) => value > 0),
    max,
    min
  }
}

export function buildUsageMultiMetricProjection(
  entries: readonly UsageMultiMetricDayInput[],
  visibleKeys: readonly UsageMultiMetricKey[] = USAGE_MULTI_METRIC_ORDER
): UsageMultiMetricProjection {
  const sorted = [...entries]
    .filter((entry) => typeof entry.day === 'string' && entry.day.length > 0)
    .sort((left, right) => left.day.localeCompare(right.day))
  const days = sorted.map((entry) => entry.day)
  const points: UsageMultiMetricPoint[] = sorted.map((entry, index) => ({
    day: entry.day,
    index,
    raw: rawValues(entry),
    normalized: { total: 0, cached: null, sessions: null, cost: null }
  }))
  const series = USAGE_MULTI_METRIC_ORDER.map((key) => buildSeries(key, points))
  for (const point of points) {
    for (const item of series) {
      point.normalized[item.key] = item.points[point.index]
    }
  }
  const available = new Set(series.filter((item) => item.hasNonZero).map((item) => item.key))
  const requested = visibleKeys.filter((key) => available.has(key))
  return {
    days,
    points,
    series,
    // Why: an all-zero metric still exists in the data, so it stays visible as a flat baseline.
    visibleKeys: requested.length > 0 ? requested : [...available],
    isEmpty: points.length === 0 || available.size === 0
  }
}

/** Keeps at least one series visible so the comparison view never collapses to an empty chart. */
export function toggleUsageMultiMetric(
  visibleKeys: readonly UsageMultiMetricKey[],
  key: UsageMultiMetricKey
): UsageMultiMetricKey[] {
  if (!visibleKeys.includes(key)) {
    return [...visibleKeys, key]
  }
  if (visibleKeys.length === 1) {
    return [...visibleKeys]
  }
  return visibleKeys.filter((candidate) => candidate !== key)
}

/**
 * Why: per-day cost and session counts are only summed when every provider in scope
 * reported them; a partial total would understate the day.
 */
export function sumFullyReported(values: readonly (number | null)[]): number | null {
  let total = 0
  for (const value of values) {
    if (value === null || !Number.isFinite(value) || value < 0) {
      return null
    }
    total += value
  }
  return total
}
