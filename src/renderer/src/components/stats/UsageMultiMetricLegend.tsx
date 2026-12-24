import { useIntlLocale } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  USAGE_MULTI_METRIC_STYLE,
  formatUsageMultiMetricAxisTick
} from './usage-multi-metric-format'
import {
  USAGE_MULTI_METRIC_ORDER,
  sumFullyReported,
  type UsageMultiMetricKey,
  type UsageMultiMetricProjection,
  type UsageMultiMetricSeries
} from './usage-multi-metric-model'

type UsageMultiMetricLegendProps = {
  projection: UsageMultiMetricProjection
  primaryKey: UsageMultiMetricKey
  labelFor: (key: UsageMultiMetricKey) => string
  onSelectPrimary: (key: UsageMultiMetricKey) => void
}

function summarizeSeriesTotal(
  key: UsageMultiMetricKey,
  series: UsageMultiMetricSeries | undefined,
  projection: UsageMultiMetricProjection,
  intlLocale: string
): string {
  if (!series?.available) {
    return '—'
  }
  const sum = sumFullyReported(projection.points.map((point) => point.raw[key]))
  return sum === null ? '—' : formatUsageMultiMetricAxisTick(key, sum, intlLocale)
}

function summarizeSeriesRange(
  key: UsageMultiMetricKey,
  series: UsageMultiMetricSeries | undefined,
  intlLocale: string
): string {
  if (!series?.available) {
    return '—'
  }
  const maxLabel = formatUsageMultiMetricAxisTick(key, series.max, intlLocale)
  if (series.max === series.min) {
    return maxLabel
  }
  const minLabel = formatUsageMultiMetricAxisTick(key, series.min, intlLocale)
  return `${minLabel} – ${maxLabel}`
}

/** Top 4-column hairline-divided KPI tabs driving the single-focus chart below. */
export function UsageMultiMetricLegend({
  projection,
  primaryKey,
  labelFor,
  onSelectPrimary
}: UsageMultiMetricLegendProps): React.JSX.Element {
  const intlLocale = useIntlLocale()
  return (
    <div
      role="tablist"
      className="-mx-4 mt-3 grid grid-cols-2 divide-x divide-y divide-border/60 border-y border-border/60 @xl:grid-cols-4 @xl:divide-y-0"
    >
      {USAGE_MULTI_METRIC_ORDER.map((key) => {
        const series = projection.series.find((item) => item.key === key)
        const selected = key === primaryKey
        const available = Boolean(series?.available)
        const style = USAGE_MULTI_METRIC_STYLE[key]
        return (
          <button
            key={key}
            type="button"
            role="tab"
            data-metric-tab={key}
            aria-selected={selected}
            disabled={!available}
            onClick={() => onSelectPrimary(key)}
            className={cn(
              'relative cursor-pointer px-4 py-3 text-left transition-colors motion-reduce:transition-none focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-45',
              selected ? 'bg-accent/35' : 'bg-transparent hover:bg-accent/25'
            )}
          >
            {selected ? (
              <span aria-hidden className={cn('absolute inset-x-0 top-0 h-0.5', style.dot)} />
            ) : null}
            <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <span aria-hidden className={cn('size-1.5 shrink-0 rounded-[2px]', style.dot)} />
              <span className="truncate">{labelFor(key)}</span>
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tracking-tight text-foreground tabular-nums">
              {summarizeSeriesTotal(key, series, projection, intlLocale)}
            </div>
            <div className="mt-0.5 truncate font-mono text-3xs text-muted-foreground tabular-nums">
              {summarizeSeriesRange(key, series, intlLocale)}
            </div>
          </button>
        )
      })}
    </div>
  )
}
