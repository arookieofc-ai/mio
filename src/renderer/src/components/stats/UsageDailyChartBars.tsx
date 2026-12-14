import { useState } from 'react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'
import { formatTokens } from './usage-formatters'
import { formatBucketAxisLabel, formatBucketRange } from './usage-daily-bucket-labels'
import type { UsageChartBucket } from './usage-daily-chart-projection'
import type { UsageDailyPriorBucket } from './usage-daily-prior-period'
import { sumSeries, type UsageDailyTokenSeries } from './usage-daily-token-series'

type UsageDailyChartBarsProps<T extends { day: string }> = {
  buckets: UsageChartBucket<T>[]
  visibleSeries: UsageDailyTokenSeries<T>[]
  seriesIndex: Map<string, number>
  firstSeriesAt: 'bottom' | 'top'
  tokensLabel: string
  maxScale: number
  comparePrior: boolean
  priorByKey: Map<string, UsageDailyPriorBucket>
  priorTotals: Map<string, number>
  partialLabel: string
}

function segmentTooltipValue<T>(
  series: UsageDailyTokenSeries<T>,
  bucket: UsageChartBucket<T>
): number {
  return bucket.entries.reduce(
    (sum, entry) => sum + (series.tooltipValue?.(entry) ?? series.value(entry)),
    0
  )
}

export function UsageDailyChartBars<T extends { day: string }>({
  buckets,
  visibleSeries,
  seriesIndex,
  firstSeriesAt,
  tokensLabel,
  maxScale,
  comparePrior,
  priorByKey,
  priorTotals,
  partialLabel
}: UsageDailyChartBarsProps<T>): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)
  const percentFormatter = new Intl.NumberFormat(intlLocale, {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero'
  })
  const formatDelta = (current: number, prior: number): string => {
    if (prior <= 0) {
      return current > 0 ? t('components.stats.usageDailyChart.newActivity', 'new') : '—'
    }
    return percentFormatter.format((current - prior) / prior)
  }

  return (
    <div>
      <div className="grid grid-flow-col auto-cols-fr gap-3">
        {buckets.map((bucket) => (
          <span
            key={bucket.key}
            className="truncate text-center text-2xs text-muted-foreground tabular-nums"
            title={formatBucketRange(bucket)}
          >
            {formatTokens(
              visibleSeries.reduce((sum, item) => sum + sumSeries(item, bucket.entries), 0),
              intlLocale
            )}
          </span>
        ))}
      </div>
      <TooltipProvider delayDuration={150}>
        <div className="relative mt-2 h-44">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 flex flex-col justify-between"
          >
            {[0, 1, 2, 3].map((line) => (
              <span
                key={line}
                className={
                  line === 3
                    ? 'border-t border-border/60'
                    : 'border-t border-dashed border-border/35'
                }
              />
            ))}
          </div>
          <div className="relative grid h-full grid-flow-col auto-cols-fr items-end gap-3">
            {buckets.map((bucket) => {
              const prior = comparePrior ? priorByKey.get(bucket.key) : undefined
              const priorTotal = comparePrior ? (priorTotals.get(bucket.key) ?? null) : null
              const dimmed = hoveredKey !== null && hoveredKey !== bucket.key
              return (
                <div
                  key={bucket.key}
                  onMouseEnter={() => setHoveredKey(bucket.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className={cn(
                    'flex h-full min-w-0 items-end justify-center gap-1 transition-opacity motion-reduce:transition-none',
                    dimmed ? 'opacity-45' : 'opacity-100'
                  )}
                >
                  {priorTotal !== null && priorTotal > 0 ? (
                    <div
                      aria-hidden
                      className="w-1.5 shrink-0 rounded-t-[2px] border border-border/60 bg-foreground/12"
                      style={{ height: `${Math.max(2, (priorTotal / maxScale) * 100)}%` }}
                    />
                  ) : null}
                  <div className="flex h-full w-5 max-w-7 shrink-0 items-end overflow-hidden rounded-t-[3px] sm:w-6">
                    <div
                      className={`flex h-full w-full gap-px ${firstSeriesAt === 'bottom' ? 'flex-col-reverse' : 'flex-col justify-end'}`}
                    >
                      {visibleSeries.map((item) => {
                        const value = sumSeries(item, bucket.entries)
                        const tooltipValue = segmentTooltipValue(item, bucket)
                        const priorIndex = seriesIndex.get(item.key) ?? -1
                        const priorSeriesValue =
                          prior && priorIndex >= 0 ? (prior.tooltipValues[priorIndex] ?? 0) : null
                        return value > 0 ? (
                          <Tooltip key={item.key}>
                            <TooltipTrigger asChild>
                              <div
                                className={`${item.className} transition-opacity hover:brightness-110 motion-reduce:transition-none`}
                                style={{ height: `${(value / maxScale) * 100}%` }}
                              />
                            </TooltipTrigger>
                            <TooltipContent side="top" sideOffset={8}>
                              <div className="text-xs">
                                <div>{formatBucketRange(bucket)}</div>
                                <div className="tabular-nums">
                                  {item.label}: {tooltipValue.toLocaleString(intlLocale)}{' '}
                                  {tokensLabel}
                                </div>
                                {priorSeriesValue !== null ? (
                                  <div className="text-muted-foreground tabular-nums">
                                    {t(
                                      'components.stats.usageDailyChart.priorSeries',
                                      'Prior: {{value}} {{unit}}',
                                      {
                                        value: priorSeriesValue.toLocaleString(intlLocale),
                                        unit: tokensLabel
                                      }
                                    )}
                                    {prior ? (
                                      <span className="ml-1">
                                        ({formatDelta(tooltipValue, priorSeriesValue)})
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                              </div>
                            </TooltipContent>
                          </Tooltip>
                        ) : null
                      })}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </TooltipProvider>
      <div className="mt-1.5 grid grid-flow-col auto-cols-fr gap-3">
        {buckets.map((bucket) => (
          <span key={bucket.key} className="truncate text-center text-2xs text-muted-foreground">
            {formatBucketAxisLabel(bucket)}
          </span>
        ))}
      </div>
      <div className="grid grid-flow-col auto-cols-fr gap-3">
        {buckets.map((bucket) => {
          const priorTotal = comparePrior ? priorTotals.get(bucket.key) : undefined
          const currentTotal = visibleSeries.reduce(
            (sum, item) => sum + sumSeries(item, bucket.entries),
            0
          )
          return (
            <span
              key={bucket.key}
              className="truncate text-center text-3xs text-muted-foreground tabular-nums"
            >
              {bucket.isIncomplete ? partialLabel : null}
              {priorTotal !== undefined ? (
                <span className="ml-0.5">{formatDelta(currentTotal, priorTotal)}</span>
              ) : null}
            </span>
          )
        })}
      </div>
    </div>
  )
}
