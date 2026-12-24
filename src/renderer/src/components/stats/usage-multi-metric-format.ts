import type { Translate } from '@/i18n/use-translate'
import { formatCost, formatTokens } from './usage-formatters'
import type { UsageMultiMetricKey, UsageMultiMetricRawValues } from './usage-multi-metric-model'

export { formatUsageMultiMetricDay } from './usage-formatters'

export type UsageMultiMetricSeriesStyle = {
  stroke: string
  dot: string
  colorVar: string
  dash?: string
  width: number
}

export const USAGE_MULTI_METRIC_STYLE: Record<UsageMultiMetricKey, UsageMultiMetricSeriesStyle> = {
  total: { stroke: 'stroke-chart-1', dot: 'bg-chart-1', colorVar: 'var(--chart-1)', width: 2 },
  cached: { stroke: 'stroke-chart-2', dot: 'bg-chart-2', colorVar: 'var(--chart-2)', width: 2 },
  activity: { stroke: 'stroke-chart-3', dot: 'bg-chart-3', colorVar: 'var(--chart-3)', width: 2 },
  cost: { stroke: 'stroke-chart-4', dot: 'bg-chart-4', colorVar: 'var(--chart-4)', width: 2 }
}

export function formatUsageMultiMetricAxisTick(
  key: UsageMultiMetricKey,
  value: number,
  intlLocale: string
): string {
  if (!Number.isFinite(value)) {
    return '0'
  }
  switch (key) {
    case 'total':
    case 'cached':
      return formatTokens(value, intlLocale)
    case 'activity':
      return Math.round(value).toLocaleString(intlLocale)
    case 'cost':
      return formatCost(value)
  }
}

export function usageMultiMetricLabel(key: UsageMultiMetricKey, t: Translate): string {
  switch (key) {
    case 'total':
      return t('components.stats.usageMultiMetric.total', 'Total tokens')
    case 'cached':
      return t('components.stats.usageMultiMetric.cached', 'Cached tokens')
    case 'activity':
      return t('components.stats.usageMultiMetric.activity', 'Activity')
    case 'cost':
      return t('components.stats.usageMultiMetric.cost', 'Est. cost')
  }
}

/** Missing per-day values render as a dash; a zero would claim the day was measured. */
export function formatUsageMultiMetricValue(
  key: UsageMultiMetricKey,
  raw: UsageMultiMetricRawValues,
  intlLocale: string,
  tokensUnit: string
): string {
  switch (key) {
    case 'total':
      return `${formatTokens(raw.total, intlLocale)} ${tokensUnit}`
    case 'cached':
      return raw.cached === null ? '—' : `${formatTokens(raw.cached, intlLocale)} ${tokensUnit}`
    case 'activity':
      return raw.activity === null ? '—' : raw.activity.toLocaleString(intlLocale)
    case 'cost':
      return raw.cost === null ? '—' : formatCost(raw.cost)
  }
}
