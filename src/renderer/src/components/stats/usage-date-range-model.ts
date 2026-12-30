import {
  formatLocalDay,
  getClaudeDailyTotal,
  getRecentUsageDays,
  getUsageIntensity
} from './usage-overview-daily-series'
import type {
  UsageOverviewDailyPoint,
  UsageOverviewInput,
  UsageOverviewModel
} from './usage-overview-types'
import { usageCostTotals } from './usage-overview-model'
import { getNewInputTokens, summarizeUsageModels } from './usage-provider-normalization'
import type { UsageDailyModel } from '../../../../shared/agent-usage/analytics/usage-analytics-types'

export type UsageDateRangePreset = 'all' | 'today' | '7d' | '30d' | '90d' | 'custom'
export type UsageDateRange = {
  preset: UsageDateRangePreset
  startDay: string | null
  endDay: string | null
}
export type UsageDateBounds = { minDay: string | null; maxDay: string; today?: string }

export const ALL_USAGE_DATES: UsageDateRange = { preset: 'all', startDay: null, endDay: null }
const PRESET_DAY_COUNTS = { '7d': 7, '30d': 30, '90d': 90 }
const RECENT_DAY_COUNT = 42
const MAX_HEATMAP_DAYS = 90

export function parseUsageDay(day: string): Date {
  return new Date(`${day}T00:00:00`)
}

export function getUsageDateBounds(
  daily: readonly UsageOverviewDailyPoint[],
  today: Date
): UsageDateBounds {
  // The daily series is sorted. Presets end at this host's latest recorded local day, or today.
  return {
    minDay: daily[0]?.day ?? null,
    today: formatLocalDay(today),
    maxDay: daily.at(-1)?.day ?? formatLocalDay(today)
  }
}

export function usagePresetRange(
  preset: Exclude<UsageDateRangePreset, 'custom'>,
  bounds: UsageDateBounds
): UsageDateRange {
  if (preset === 'all') {
    return ALL_USAGE_DATES
  }
  if (preset === 'today') {
    const day = bounds.today ?? bounds.maxDay
    return { preset, startDay: day, endDay: day }
  }
  const start = parseUsageDay(bounds.maxDay)
  start.setDate(start.getDate() - PRESET_DAY_COUNTS[preset] + 1)
  return { preset, startDay: formatLocalDay(start), endDay: bounds.maxDay }
}

export function clampUsageDateRange(
  range: UsageDateRange,
  bounds: UsageDateBounds
): UsageDateRange {
  if (range.preset !== 'custom') {
    return usagePresetRange(range.preset, bounds)
  }
  const { minDay, maxDay } = bounds
  const { startDay, endDay } = range
  if (!minDay || !startDay || startDay > maxDay || (endDay ?? startDay) < minDay) {
    return ALL_USAGE_DATES
  }
  return {
    preset: 'custom',
    startDay: startDay < minDay ? minDay : startDay,
    endDay: endDay && endDay > maxDay ? maxDay : endDay
  }
}

export function pickUsageDay(
  range: UsageDateRange,
  day: string,
  { minDay, maxDay }: UsageDateBounds
): UsageDateRange {
  if (!minDay || day < minDay || day > maxDay) {
    return range
  }
  const pending = range.preset === 'custom' && !range.endDay ? range.startDay : null
  if (!pending) {
    return { preset: 'custom', startDay: day, endDay: null }
  }
  return day < pending
    ? { preset: 'custom', startDay: day, endDay: pending }
    : { preset: 'custom', startDay: pending, endDay: day }
}

type UsageWindow = {
  overview: UsageOverviewModel
  heatmapDays: UsageOverviewDailyPoint[]
  windowNote: { fullScanCost: boolean; fullScanProviderDetails: boolean } | null
}
type ProviderDaily = {
  [Provider in keyof UsageOverviewInput]: Pick<UsageOverviewInput[Provider], 'daily'>
}

function sumProviderWindow(
  id: keyof ProviderDaily,
  input: ProviderDaily,
  includes: (day: string) => boolean,
  dailyMetrics: boolean,
  dailyDetails: boolean
) {
  let sessions = 0
  const dailyModels: UsageDailyModel[] = []
  let activityCount = 0
  let estimatedCostUsd: number | null = null
  let hasPartialCost = false
  const totals = {
    totalTokens: 0,
    newInputTokens: 0,
    outputTokens: 0,
    cacheTokens: 0,
    reasoningTokens: 0,
    activeDays: 0
  }
  for (const point of input[id].daily) {
    if (!includes(point.day)) {
      continue
    }
    const cache =
      'cachedInputTokens' in point
        ? point.cachedInputTokens
        : point.cacheReadTokens + point.cacheWriteTokens
    const total = 'totalTokens' in point ? point.totalTokens : getClaudeDailyTotal(point)
    totals.totalTokens += total
    totals.newInputTokens +=
      'cachedInputTokens' in point ? getNewInputTokens(point) : point.inputTokens
    totals.outputTokens += point.outputTokens
    totals.cacheTokens += cache
    const reasoning = 'reasoningOutputTokens' in point ? point.reasoningOutputTokens : 0
    totals.reasoningTokens += reasoning
    if (id === 'opencode') {
      totals.outputTokens += reasoning
    }
    totals.activeDays += Number(total > 0)
    activityCount += point.activityCount ?? 0
    sessions += point.sessions ?? 0
    if (dailyDetails && point.models) {
      for (const model of point.models) {
        dailyModels.push(model)
      }
    }
    if (point.estimatedCostUsd != null) {
      estimatedCostUsd = (estimatedCostUsd ?? 0) + point.estimatedCostUsd
    }
    hasPartialCost ||= total > 0 && (point.estimatedCostUsd == null || !!point.hasUnpricedModels)
  }
  const models = summarizeUsageModels(dailyModels)
  return {
    ...totals,
    ...(dailyMetrics ? { activityCount, estimatedCostUsd, hasPartialCost } : {}),
    ...(dailyDetails
      ? { sessions, models, topModel: models[0]?.label ?? null, topProject: null }
      : {})
  }
}

export function buildUsageWindow(
  overview: UsageOverviewModel,
  input: ProviderDaily,
  range: Pick<UsageDateRange, 'startDay' | 'endDay'>,
  today: Date
): UsageWindow {
  const { startDay } = range
  if (!startDay) {
    return {
      overview,
      heatmapDays: getRecentUsageDays(overview.daily, RECENT_DAY_COUNT, today),
      windowNote: null
    }
  }
  const endDay = range.endDay ?? startDay
  const includes = (day: string): boolean => day >= startDay && day <= endDay
  const window = overview.daily.filter((point) => includes(point.day))
  let totalTokens = 0
  let activeDays = 0
  let bestDay: UsageOverviewDailyPoint | null = null
  for (const point of window) {
    totalTokens += point.totalTokens
    activeDays += Number(point.totalTokens > 0)
    if (point.totalTokens > (bestDay?.totalTokens ?? 0)) {
      bestDay = point
    }
  }
  const daily = window.map((point) => ({
    ...point,
    intensity: getUsageIntensity(point.totalTokens, bestDay?.totalTokens ?? 0)
  }))
  // Old hosts lack both fields. Keep their explicitly labelled full-scan figures together.
  const dailyMetrics = overview.providers.every(
    ({ id, hasData }) =>
      (!hasData || input[id].daily.length > 0) &&
      input[id].daily.every(
        (point) => point.activityCount !== undefined && point.estimatedCostUsd !== undefined
      )
  )
  const dailyDetails =
    dailyMetrics &&
    overview.providers.every(({ id }) =>
      input[id].daily.every((point) => point.models !== undefined && point.sessions !== undefined)
    )
  const providers = overview.providers.map((provider) => {
    const totals = sumProviderWindow(provider.id, input, includes, dailyMetrics, dailyDetails)
    return { ...provider, ...totals, hasData: totals.activeDays > 0 }
  })
  const newInputTokens = providers.reduce((sum, provider) => sum + provider.newInputTokens, 0)
  const cacheTokens = providers.reduce((sum, provider) => sum + provider.cacheTokens, 0)
  const heatmapDays = getRecentUsageDays(daily, MAX_HEATMAP_DAYS, parseUsageDay(endDay)).filter(
    (point) => point.day >= startDay
  )
  let cacheWriteTokens: number | null = input.claude.daily.reduce(
    (sum, point) => sum + (includes(point.day) ? point.cacheWriteTokens : 0),
    0
  )
  for (const point of input.opencode.daily) {
    if (!includes(point.day)) {
      continue
    }
    if (point.cachedInputTokens > 0 && point.cacheWriteInputTokens === undefined) {
      cacheWriteTokens = null
      break
    }
    cacheWriteTokens += point.cacheWriteInputTokens ?? 0
  }
  return {
    overview: {
      ...overview,
      providers,
      ...(dailyMetrics ? usageCostTotals(providers) : {}),
      sessions: providers.reduce((sum, provider) => sum + provider.sessions, 0),
      activityCount: providers.reduce((sum, provider) => sum + provider.activityCount, 0),
      dataProviderCount: providers.filter((provider) => provider.hasData).length,
      hasAnyData: activeDays > 0,
      totalTokens,
      activeDays,
      bestDay: bestDay && { ...bestDay, intensity: 4 },
      daily,
      newInputTokens,
      cacheTokens,
      cacheWriteTokens,
      outputTokens: providers.reduce((sum, provider) => sum + provider.outputTokens, 0),
      reasoningTokens: providers.reduce((sum, provider) => sum + provider.reasoningTokens, 0),
      cacheShare:
        newInputTokens + cacheTokens > 0 ? cacheTokens / (newInputTokens + cacheTokens) : null
    },
    heatmapDays,
    windowNote: {
      fullScanCost: !dailyMetrics,
      fullScanProviderDetails:
        !dailyDetails &&
        (overview.providers.some(
          (provider) =>
            provider.sessions ||
            provider.activityCount ||
            provider.topModel ||
            provider.topProject ||
            provider.models.length
        ) ||
          overview.estimatedCostUsd !== null)
    }
  }
}
