import { useId } from 'react'
import { useIntlLocale } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  USAGE_MULTI_METRIC_CHART_HEIGHT,
  USAGE_MULTI_METRIC_CHART_WIDTH,
  USAGE_MULTI_METRIC_PAD_LEFT,
  USAGE_MULTI_METRIC_PAD_TOP,
  USAGE_MULTI_METRIC_PAD_RIGHT,
  USAGE_MULTI_METRIC_VIEW_HEIGHT,
  USAGE_MULTI_METRIC_VIEW_WIDTH,
  buildUsageMultiMetricAreaSegments,
  buildUsageMultiMetricSegments,
  usageMultiMetricPointX,
  usageMultiMetricPointY
} from './usage-multi-metric-geometry'
import {
  USAGE_MULTI_METRIC_STYLE,
  formatUsageMultiMetricAxisTick
} from './usage-multi-metric-format'
import type { UsageMultiMetricPoint, UsageMultiMetricSeries } from './usage-multi-metric-model'

type UsageMultiMetricChartProps = {
  points: readonly UsageMultiMetricPoint[]
  primarySeries: UsageMultiMetricSeries | null
  overlaySeries: UsageMultiMetricSeries | null
  activeIndex: number | null
  onHoverIndex: (index: number | null) => void
  onReadKey: (event: React.KeyboardEvent<HTMLDivElement>) => void
  ariaLabel: string
}

const LABEL_EVERY = 8

function renderActiveSeriesDot(
  series: UsageMultiMetricSeries | null,
  point: UsageMultiMetricPoint | null,
  count: number,
  radius: number,
  strokeWidth: number
): React.JSX.Element | null {
  if (!series || !point) {
    return null
  }
  const dotY = series.points[point.index]
  return dotY !== null && dotY !== undefined ? (
    <circle
      cx={usageMultiMetricPointX(point.index, count)}
      cy={usageMultiMetricPointY(dotY)}
      r={radius}
      className={cn(USAGE_MULTI_METRIC_STYLE[series.key].stroke, 'fill-card')}
      strokeWidth={strokeWidth}
    />
  ) : null
}

const overlayStrokeDash = { strokeDasharray: '4 3' }

function renderSeriesStroke(series: UsageMultiMetricSeries, overlay: boolean): React.JSX.Element[] {
  return buildUsageMultiMetricSegments(series.points).map((path, index) => (
    <path
      key={`${overlay ? 'overlay' : 'primary'}-${series.key}-${index}`}
      d={path}
      fill="none"
      strokeWidth={overlay ? 1.6 : 2}
      {...(overlay ? overlayStrokeDash : null)}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={USAGE_MULTI_METRIC_STYLE[series.key].stroke}
    />
  ))
}

export function UsageMultiMetricChart({
  points,
  primarySeries,
  overlaySeries,
  activeIndex,
  onHoverIndex,
  onReadKey,
  ariaLabel
}: UsageMultiMetricChartProps): React.JSX.Element {
  const intlLocale = useIntlLocale()
  const areaGradientId = `${useId().replace(/:/g, '')}-area`
  const count = points.length
  const activePoint = activeIndex === null ? null : (points[activeIndex] ?? null)
  const labelStep = Math.max(1, Math.ceil(count / LABEL_EVERY))
  const flatPrimary = primarySeries ? primarySeries.max === primarySeries.min : false
  const axisTicks = flatPrimary ? [0.5] : [0, 0.5, 1]

  const handlePointerMove = (event: React.MouseEvent<SVGSVGElement>): void => {
    if (count === 0) {
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    const scale = USAGE_MULTI_METRIC_VIEW_WIDTH / Math.max(rect.width, 1)
    const x = (event.clientX - rect.left) * scale
    const ratio = (x - USAGE_MULTI_METRIC_PAD_LEFT) / Math.max(USAGE_MULTI_METRIC_CHART_WIDTH, 1)
    onHoverIndex(Math.min(count - 1, Math.max(0, Math.round(ratio * Math.max(count - 1, 0)))))
  }

  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={ariaLabel}
      className="mt-2 overflow-x-auto rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onKeyDown={onReadKey}
      onBlur={() => onHoverIndex(null)}
    >
      <svg
        viewBox={`0 0 ${USAGE_MULTI_METRIC_VIEW_WIDTH} ${USAGE_MULTI_METRIC_VIEW_HEIGHT}`}
        className="block h-auto w-full select-none"
        aria-hidden
        onMouseMove={handlePointerMove}
        onMouseLeave={() => onHoverIndex(null)}
      >
        {primarySeries ? (
          <defs>
            <linearGradient id={areaGradientId} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={USAGE_MULTI_METRIC_STYLE[primarySeries.key].colorVar}
                stopOpacity={0.22}
              />
              <stop
                offset="100%"
                stopColor={USAGE_MULTI_METRIC_STYLE[primarySeries.key].colorVar}
                stopOpacity={0}
              />
            </linearGradient>
          </defs>
        ) : null}
        {[0, 0.5, 1].map((fraction) => {
          const y = usageMultiMetricPointY(fraction)
          return (
            <line
              key={fraction}
              x1={USAGE_MULTI_METRIC_PAD_LEFT}
              x2={USAGE_MULTI_METRIC_VIEW_WIDTH - USAGE_MULTI_METRIC_PAD_RIGHT}
              y1={y}
              y2={y}
              className={fraction === 0 ? 'stroke-border/70' : 'stroke-border/35'}
              strokeDasharray={fraction === 0 ? undefined : '2 4'}
            />
          )
        })}
        {primarySeries
          ? axisTicks.map((fraction) => {
              const y = usageMultiMetricPointY(fraction)
              const value = flatPrimary
                ? primarySeries.max
                : primarySeries.min + (primarySeries.max - primarySeries.min) * fraction
              return (
                <text
                  key={`tick-${fraction}`}
                  x={USAGE_MULTI_METRIC_PAD_LEFT - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-muted-foreground font-mono text-[8.5px] tabular-nums"
                >
                  {formatUsageMultiMetricAxisTick(primarySeries.key, value, intlLocale)}
                </text>
              )
            })
          : null}
        {primarySeries
          ? buildUsageMultiMetricAreaSegments(primarySeries.points).map((areaPath, index) => (
              <path
                key={`area-${primarySeries.key}-${index}`}
                d={areaPath}
                fill={`url(#${areaGradientId})`}
              />
            ))
          : null}
        {points.map((point, index) =>
          index % labelStep === 0 || index === count - 1 ? (
            <text
              key={point.day}
              x={usageMultiMetricPointX(index, count)}
              y={USAGE_MULTI_METRIC_VIEW_HEIGHT - 6}
              textAnchor={index === 0 ? 'start' : index === count - 1 ? 'end' : 'middle'}
              className="fill-muted-foreground font-mono text-[8.5px] tabular-nums"
            >
              {point.day.slice(5)}
            </text>
          ) : null
        )}
        {overlaySeries ? <g>{renderSeriesStroke(overlaySeries, true)}</g> : null}
        {primarySeries ? (
          <g>
            {renderSeriesStroke(primarySeries, false)}
            {primarySeries.points.filter((value) => value !== null).length === 1
              ? primarySeries.points.map((value, index) =>
                  value === null ? null : (
                    <circle
                      key={`single-${primarySeries.key}-${index}`}
                      cx={usageMultiMetricPointX(index, count)}
                      cy={usageMultiMetricPointY(value)}
                      r={2.5}
                      className={cn(
                        USAGE_MULTI_METRIC_STYLE[primarySeries.key].stroke,
                        'fill-card'
                      )}
                      strokeWidth={2}
                    />
                  )
                )
              : null}
          </g>
        ) : null}
        {activePoint ? (
          <line
            x1={usageMultiMetricPointX(activePoint.index, count)}
            x2={usageMultiMetricPointX(activePoint.index, count)}
            y1={USAGE_MULTI_METRIC_PAD_TOP}
            y2={USAGE_MULTI_METRIC_PAD_TOP + USAGE_MULTI_METRIC_CHART_HEIGHT}
            className="stroke-border"
            strokeDasharray="2 2"
          />
        ) : null}
        {renderActiveSeriesDot(overlaySeries, activePoint, count, 2.6, 1.8)}
        {renderActiveSeriesDot(primarySeries, activePoint, count, 3, 2)}
      </svg>
    </div>
  )
}
