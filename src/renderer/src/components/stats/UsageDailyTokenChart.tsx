import { useMemo, useState } from 'react'
import { HelpCircle } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatTokens } from './usage-formatters'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { UsageDailyChartBars } from './UsageDailyChartBars'
import { UsageDailyChartLegend } from './UsageDailyChartLegend'
import { UsageDailyChartTable } from './UsageDailyChartTable'
import { UsageDailyComparePriorToggle } from './UsageDailyComparePriorToggle'
import { buildPriorBucketValues } from './usage-daily-prior-period'
import {
  bucketUsageDays,
  type UsageChartBucket,
  type UsageChartBucketKind
} from './usage-daily-chart-projection'
import { sumSeries, type UsageDailyTokenSeries } from './usage-daily-token-series'

type UsageDailyTokenChartProps<T extends { day: string }> = {
  title: string
  description: string
  tokensLabel: string
  daily: T[]
  /** Listed in legend order. */
  series: UsageDailyTokenSeries<T>[]
  /** Where the first series sits in each bar; keeps each provider's stack order. */
  firstSeriesAt: 'bottom' | 'top'
  /** Provider-reported day total, shown while every series is visible. */
  total: (entry: T) => number
}

const BUCKET_LIMIT = 10

export function UsageDailyTokenChart<T extends { day: string }>({
  title,
  description,
  tokensLabel,
  daily,
  series,
  firstSeriesAt,
  total
}: UsageDailyTokenChartProps<T>): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [bucketKind, setBucketKind] = useState<UsageChartBucketKind>('day')
  const [comparePrior, setComparePrior] = useState(false)

  const buckets = useMemo(
    () => bucketUsageDays(daily, bucketKind).slice(-BUCKET_LIMIT),
    [daily, bucketKind]
  )
  const allBuckets = useMemo(() => bucketUsageDays(daily, bucketKind), [daily, bucketKind])
  const visibleSeries = series.filter((item) => !hiddenKeys.has(item.key))
  const isFiltered = hiddenKeys.size > 0
  const seriesIndex = useMemo(
    () => new Map(series.map((item, index) => [item.key, index])),
    [series]
  )
  const priorByKey = useMemo(
    () =>
      buildPriorBucketValues(
        allBuckets,
        buckets,
        (entry) => series.map((item) => Math.max(0, item.value(entry))),
        (entry) => series.map((item) => item.tooltipValue?.(entry) ?? item.value(entry))
      ),
    [allBuckets, buckets, series]
  )
  const priorTotals = useMemo(
    () => new Map([...priorByKey].map(([key, prior]) => [key, prior.total])),
    [priorByKey]
  )
  const canComparePrior = priorByKey.size > 0
  const isComparing = comparePrior && canComparePrior
  const priorDaysMissing = buckets.length - priorByKey.size

  const getVisibleTotal = (bucket: UsageChartBucket<T>): number =>
    bucket.entries.reduce(
      (sum, entry) =>
        sum + visibleSeries.reduce((acc, item) => acc + Math.max(0, item.value(entry)), 0),
      0
    )
  const getFullTotal = (bucket: UsageChartBucket<T>): number =>
    bucket.entries.reduce((sum, entry) => {
      const dayTotal = total(entry)
      return sum + (Number.isFinite(dayTotal) && dayTotal > 0 ? dayTotal : 0)
    }, 0)
  const visibleTotal = buckets.reduce((sum, bucket) => sum + getVisibleTotal(bucket), 0)
  const fullTotal = buckets.reduce((sum, bucket) => sum + getFullTotal(bucket), 0)
  const seriesTotals = useMemo(
    () =>
      new Map<string, number>(
        series.map((item) => [
          item.key,
          buckets.reduce((sum, bucket) => sum + sumSeries(item, bucket.entries), 0)
        ])
      ),
    [buckets, series]
  )
  const priorVisibleTotal = [...priorByKey.values()].reduce(
    (sum, prior) =>
      sum +
      visibleSeries.reduce(
        (acc, item) => acc + (prior.values[seriesIndex.get(item.key) ?? -1] ?? 0),
        0
      ),
    0
  )
  const maxScale = Math.max(
    1,
    ...buckets.map(getVisibleTotal),
    ...(isComparing ? [...priorTotals.values()] : [])
  )

  const toggleSeries = (key: string): void => {
    setHiddenKeys((current) => {
      const next = new Set(current)
      if (!next.delete(key)) {
        next.add(key)
      }
      return next
    })
  }

  const isolateSeries = (key: string): void => {
    setHiddenKeys((current) => {
      const isSolo = current.size === series.length - 1 && !current.has(key)
      if (isSolo) {
        return new Set()
      }
      return new Set(series.filter((item) => item.key !== key).map((item) => item.key))
    })
  }

  return (
    <section className="rounded-lg border border-border/60 bg-card/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h4 className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
              {title}
            </h4>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={description}
                    className="inline-flex size-4 shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                  >
                    <HelpCircle className="size-3" aria-hidden />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={4}>
                  {description}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="font-mono text-2xl font-semibold tracking-tight text-foreground tabular-nums">
              {formatTokens(visibleTotal, intlLocale)}
            </span>
            <p className="text-2xs text-muted-foreground" data-testid="usage-chart-total">
              {isFiltered
                ? t(
                    'auto.components.stats.UsageDailyTokenChart.filteredTotal',
                    '{{shown}} shown from {{full}}; other series are hidden.',
                    {
                      shown: formatTokens(visibleTotal, intlLocale),
                      full: formatTokens(fullTotal, intlLocale)
                    }
                  )
                : t(
                    'auto.components.stats.UsageDailyTokenChart.fullTotal',
                    '{{shown}} total across all series.',
                    { shown: formatTokens(visibleTotal, intlLocale) }
                  )}
            </p>
            {isFiltered ? (
              <button
                type="button"
                className="rounded text-2xs font-medium text-foreground underline decoration-border underline-offset-2 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setHiddenKeys(new Set())}
              >
                {t('auto.components.stats.UsageDailyTokenChart.showAllSeries', 'Show all')}
              </button>
            ) : null}
            {isComparing ? (
              <span className="rounded-full border border-border/60 bg-muted/50 px-2 py-0.5 text-3xs text-muted-foreground tabular-nums">
                {t('components.stats.usageDailyChart.priorTotalLabel', 'Prior period: {{value}}', {
                  value: formatTokens(priorVisibleTotal, intlLocale)
                })}
                {priorDaysMissing > 0
                  ? t(
                      'components.stats.usageDailyChart.priorGaps',
                      ' · {{count}} displayed days have no earlier record',
                      { count: priorDaysMissing }
                    )
                  : ''}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <UsageDailyComparePriorToggle
            pressed={isComparing}
            available={canComparePrior}
            onPressedChange={setComparePrior}
          />
          <SegmentedControl
            value={bucketKind}
            ariaLabel={t('auto.components.stats.UsageDailyTokenChart.bucketAriaLabel', 'Group by')}
            onValueChange={setBucketKind}
            options={[
              {
                value: 'day',
                label: t('auto.components.stats.UsageDailyTokenChart.byDay', 'Day')
              },
              {
                value: 'week',
                label: t('auto.components.stats.UsageDailyTokenChart.byWeek', 'Week')
              }
            ]}
          />
        </div>
      </div>

      <div className="mt-3 mb-3">
        <UsageDailyChartLegend
          series={series}
          seriesTotals={seriesTotals}
          hiddenKeys={hiddenKeys}
          visibleCount={visibleSeries.length}
          onToggle={toggleSeries}
          onIsolate={isolateSeries}
        />
      </div>

      {buckets.length === 0 ? (
        <div className="flex h-32 items-center justify-center rounded-md border border-dashed border-border/60 text-sm text-muted-foreground">
          {t('auto.components.stats.UsageDailyTokenChart.empty', 'No daily totals in this range.')}
        </div>
      ) : (
        <UsageDailyChartBars
          buckets={buckets}
          visibleSeries={visibleSeries}
          seriesIndex={seriesIndex}
          firstSeriesAt={firstSeriesAt}
          tokensLabel={tokensLabel}
          maxScale={maxScale}
          comparePrior={isComparing}
          priorByKey={priorByKey}
          priorTotals={priorTotals}
          partialLabel={t('auto.components.stats.UsageDailyTokenChart.partial', 'partial')}
        />
      )}

      {buckets.length > 0 ? (
        <div className="mt-3 border-t border-border/60 pt-2">
          <UsageDailyChartTable
            buckets={buckets}
            visibleSeries={visibleSeries}
            comparePrior={isComparing}
            priorByKey={priorByKey}
            priorTotals={priorTotals}
          />
        </div>
      ) : null}
    </section>
  )
}
