export type UsageChartBucketKind = 'day' | 'week'

export type UsageChartBucket<T> = {
  key: string
  startDay: string
  endDay: string
  entries: T[]
  /** Why: a trailing week that runs past today is still collecting days, so its total is partial. */
  isIncomplete: boolean
}

const DAY_MS = 86_400_000
const WEEK_MS = DAY_MS * 7

export function parseUsageUtcDay(day: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) {
    return null
  }
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(time) ? null : time
}

export function formatUsageUtcDay(time: number): string {
  const date = new Date(time)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

/** Monday, so a calendar week never splits a weekend across two buckets. */
function weekStartOf(time: number): number {
  const weekday = new Date(time).getUTCDay()
  return time - ((weekday + 6) % 7) * DAY_MS
}

function todayUtcDay(): string {
  const now = new Date()
  return formatUsageUtcDay(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
}

export function bucketUsageDaysByWeek<T extends { day: string }>(
  entries: readonly T[],
  anchorDay: string = todayUtcDay()
): UsageChartBucket<T>[] {
  const anchor = parseUsageUtcDay(anchorDay)
  const byWeek = new Map<number, T[]>()
  for (const entry of entries) {
    const time = parseUsageUtcDay(entry.day)
    if (time === null) {
      continue
    }
    const start = weekStartOf(time)
    const bucket = byWeek.get(start)
    if (bucket) {
      bucket.push(entry)
    } else {
      byWeek.set(start, [entry])
    }
  }
  if (byWeek.size === 0) {
    return []
  }
  const starts = [...byWeek.keys()].sort((left, right) => left - right)
  const buckets: UsageChartBucket<T>[] = []
  for (let start = starts[0]; start <= starts.at(-1)!; start += WEEK_MS) {
    const end = start + WEEK_MS - DAY_MS
    buckets.push({
      key: formatUsageUtcDay(start),
      startDay: formatUsageUtcDay(start),
      endDay: formatUsageUtcDay(end),
      entries: (byWeek.get(start) ?? []).sort((left, right) => left.day.localeCompare(right.day)),
      isIncomplete: anchor !== null && end > anchor
    })
  }
  return buckets
}

export function bucketUsageDays<T extends { day: string }>(
  entries: readonly T[],
  kind: UsageChartBucketKind,
  anchorDay?: string
): UsageChartBucket<T>[] {
  if (kind === 'week') {
    return bucketUsageDaysByWeek(entries, anchorDay)
  }
  const anchor = parseUsageUtcDay(anchorDay ?? todayUtcDay())
  const byDay = new Map<string, T>()
  for (const entry of entries) {
    byDay.set(entry.day, entry)
  }
  return [...byDay.keys()]
    .sort((left, right) => left.localeCompare(right))
    .map((day) => {
      const time = parseUsageUtcDay(day)
      return {
        key: day,
        startDay: day,
        endDay: day,
        entries: [byDay.get(day)!],
        isIncomplete: anchor !== null && time !== null && time >= anchor
      }
    })
}
