import { useMemo, useState } from 'react'
import { HelpCircle } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  USAGE_MULTI_METRIC_STYLE,
  formatUsageMultiMetricDay,
  formatUsageMultiMetricValue,
  usageMultiMetricLabel
} from './usage-multi-metric-format'
import { UsageMultiMetricChart } from './UsageMultiMetricChart'
import { UsageMultiMetricLegend } from './UsageMultiMetricLegend'
import { UsageMultiMetricTable } from './UsageMultiMetricTable'
import {
  buildUsageMultiMetricProjection,
  USAGE_MULTI_METRIC_ORDER,
  type UsageMultiMetricDayInput,
  type UsageMultiMetricKey
} from './usage-multi-metric-model'

type UsageMultiMetricCompareCardProps = {
  days: readonly UsageMultiMetricDayInput[]
  className?: string
}

export function UsageMultiMetricCompareCard({
  days,
  className
}: UsageMultiMetricCompareCardProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const tokensUnit = t('components.stats.usageMultiMetric.tokensUnit', 'tokens')
  const [selectedPrimary, setSelectedPrimary] = useState<UsageMultiMetricKey>('total')
  const [selectedOverlay, setSelectedOverlay] = useState<UsageMultiMetricKey | null>(null)
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null)
  const projection = useMemo(
    () => buildUsageMultiMetricProjection(days, USAGE_MULTI_METRIC_ORDER),
    [days]
  )
  const primarySeries =
    projection.series.find((series) => series.key === selectedPrimary && series.available) ??
    projection.series.find((series) => series.available) ??
    null
  const primaryKey: UsageMultiMetricKey = primarySeries?.key ?? 'total'
  const overlaySeries =
    selectedOverlay && selectedOverlay !== primaryKey
      ? (projection.series.find((series) => series.key === selectedOverlay && series.available) ??
        null)
      : null
  const shownSeries = [primarySeries, overlaySeries].filter(
    (item): item is NonNullable<typeof item> => item !== null
  )
  const overlayCandidates = projection.series.filter(
    (series) => series.available && series.key !== primaryKey
  )
  const unavailable = projection.series.filter((series) => series.points.includes(null))
  const activePoint = focusedIndex === null ? null : (projection.points[focusedIndex] ?? null)
  const labelFor = (key: UsageMultiMetricKey): string => usageMultiMetricLabel(key, t)
  const description = [
    t(
      'components.stats.usageMultiMetric.description',
      'Each metric is scaled to its own range; focus the chart and use arrow keys to read a day.'
    ),
    t(
      'components.stats.usageMultiMetric.activityDescription',
      'Activity counts Claude turns and other providers’ usage events.'
    )
  ].join(' ')
  const legacyTotals =
    unavailable.every(
      (series) => !series.available && (series.key === 'activity' || series.key === 'cost')
    ) && days.every((day) => day.activityCount === null && day.estimatedCostUsd === null)

  const focusIndex = (index: number): void => {
    if (projection.points.length === 0) {
      return
    }
    setFocusedIndex(Math.min(projection.points.length - 1, Math.max(0, index)))
  }

  const handleReadKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (projection.points.length === 0) {
      return
    }
    const current = focusedIndex ?? projection.points.length - 1
    const moves: Record<string, number> = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      Home: 0,
      End: projection.points.length - 1
    }
    if (!(event.key in moves)) {
      return
    }
    event.preventDefault()
    focusIndex(moves[event.key])
  }

  return (
    <section
      className={cn(
        '@container overflow-hidden rounded-lg border border-border/60 bg-card/40 p-4',
        className
      )}
    >
      <div className="flex items-center gap-1.5">
        <h4 className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('components.stats.usageMultiMetric.title', 'Daily metric comparison')}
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

      {projection.isEmpty ? (
        <p className="mt-4 rounded-lg border border-dashed border-border/60 px-3 py-4 text-xs text-muted-foreground">
          {t('components.stats.usageMultiMetric.empty', 'No daily token activity in this range.')}
        </p>
      ) : (
        <>
          <UsageMultiMetricLegend
            projection={projection}
            primaryKey={primaryKey}
            labelFor={labelFor}
            onSelectPrimary={(key) => {
              setSelectedPrimary(key)
              if (selectedOverlay === key) {
                setSelectedOverlay(null)
              }
            }}
          />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-2xs text-muted-foreground">
            <div
              aria-live="polite"
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums"
            >
              {activePoint ? (
                <>
                  <span className="font-mono font-medium text-foreground">
                    {formatUsageMultiMetricDay(activePoint.day, intlLocale)}
                  </span>
                  {shownSeries.map((series) => (
                    <span key={series.key} className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden
                        className={cn(
                          'size-1.5 shrink-0 rounded-full',
                          USAGE_MULTI_METRIC_STYLE[series.key].dot
                        )}
                      />
                      {labelFor(series.key)}:{' '}
                      <span className="font-mono text-foreground">
                        {formatUsageMultiMetricValue(
                          series.key,
                          activePoint.raw,
                          intlLocale,
                          tokensUnit
                        )}
                      </span>
                    </span>
                  ))}
                </>
              ) : (
                <span>
                  {t(
                    'components.stats.usageMultiMetric.focusHint',
                    'Hover or focus the chart to read every visible metric for a day.'
                  )}
                </span>
              )}
            </div>

            {overlayCandidates.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-0.5 text-3xs text-muted-foreground">
                  {t('components.stats.usageMultiMetric.compareOverlay', 'Compare')}:
                </span>
                {overlayCandidates.map((candidate) => {
                  const active = overlaySeries?.key === candidate.key
                  return (
                    <button
                      key={candidate.key}
                      type="button"
                      data-overlay-key={candidate.key}
                      aria-pressed={active}
                      onClick={() =>
                        setSelectedOverlay((current) =>
                          current === candidate.key ? null : candidate.key
                        )
                      }
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-3xs transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        active
                          ? 'border-border bg-card text-foreground shadow-xs'
                          : 'border-border/50 text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'size-1.5 shrink-0 rounded-full',
                          USAGE_MULTI_METRIC_STYLE[candidate.key].dot
                        )}
                      />
                      {labelFor(candidate.key)}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>

          <UsageMultiMetricChart
            points={projection.points}
            primarySeries={primarySeries}
            overlaySeries={overlaySeries}
            activeIndex={focusedIndex}
            onHoverIndex={setFocusedIndex}
            onReadKey={handleReadKey}
            ariaLabel={t(
              'components.stats.usageMultiMetric.chartAriaLabel',
              'Daily metric comparison. Use the left and right arrow keys to read each day.'
            )}
          />

          <div className="mt-2 border-t border-border/50 pt-1">
            <UsageMultiMetricTable projection={projection} labelFor={labelFor} />
          </div>

          {unavailable.length > 0 ? (
            <p className="mt-2 text-3xs text-muted-foreground">
              {legacyTotals
                ? t(
                    'components.stats.usageMultiMetric.unavailable',
                    'Not plotted per day: {{metrics}}. The scanners report these totals for the whole scan range only.',
                    { metrics: unavailable.map((series) => labelFor(series.key)).join(', ') }
                  )
                : t(
                    'components.stats.usageMultiMetric.incomplete',
                    'Missing daily data for {{metrics}}. Gaps and dashes indicate incomplete figures.',
                    { metrics: unavailable.map((series) => labelFor(series.key)).join(', ') }
                  )}
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}
