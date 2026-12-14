import { useTranslate } from '@/i18n/use-translate'
import type { ChatDiffTimelineStep } from './chat-diff-timeline-model'

const CHART_WIDTH = 320
const CHART_HEIGHT = 88
const CHART_PADDING = { top: 10, right: 8, bottom: 8, left: 8 }
const CURVE_STROKE = {
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  vectorEffect: 'non-scaling-stroke'
} as const
const SELECTED_RING = {
  r: 5.2,
  fill: 'none',
  stroke: 'var(--ring)',
  strokeWidth: 1.2,
  vectorEffect: 'non-scaling-stroke'
} as const

/** Responsive cumulative curves; the parent supplies the chart surface, so no fixed-pixel hit strips. */
export function ChatDiffTimelineChart({
  steps,
  selectedIndex
}: {
  steps: readonly ChatDiffTimelineStep[]
  selectedIndex: number
}): React.JSX.Element {
  const t = useTranslate()
  const plotWidth = CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right
  const plotHeight = CHART_HEIGHT - CHART_PADDING.top - CHART_PADDING.bottom
  const last = steps.at(-1)
  const maxValue = Math.max(1, last?.cumulativeAdded ?? 0, last?.cumulativeRemoved ?? 0)
  const baselineY = CHART_PADDING.top + plotHeight
  const getX = (index: number): number =>
    steps.length <= 1
      ? CHART_PADDING.left + plotWidth / 2
      : CHART_PADDING.left + (index / (steps.length - 1)) * plotWidth
  const getY = (value: number): number =>
    baselineY - (Math.max(0, value) / (maxValue * 1.1)) * plotHeight
  const pointList = (key: 'cumulativeAdded' | 'cumulativeRemoved'): string =>
    steps.map((step, index) => `${getX(index)},${getY(step[key])}`).join(' ')
  const selectedX = selectedIndex !== -1 ? getX(selectedIndex) : null

  return (
    <svg
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      className="block h-20 w-full"
      role="img"
      aria-label={t(
        'components.rightSidebar.chatChanges.timelineChartLabel',
        'Cumulative added and removed lines across {{count}} turns',
        { count: steps.length }
      )}
    >
      <line
        x1={CHART_PADDING.left}
        y1={getY(maxValue / 2)}
        x2={CHART_WIDTH - CHART_PADDING.right}
        y2={getY(maxValue / 2)}
        stroke="var(--border)"
        strokeDasharray="2 4"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={CHART_PADDING.left}
        y1={baselineY}
        x2={CHART_WIDTH - CHART_PADDING.right}
        y2={baselineY}
        stroke="var(--border)"
        vectorEffect="non-scaling-stroke"
      />
      {selectedX !== null ? (
        <line
          x1={selectedX}
          y1={CHART_PADDING.top}
          x2={selectedX}
          y2={baselineY}
          stroke="var(--ring)"
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      <polyline
        fill="none"
        stroke="var(--diff-added)"
        {...CURVE_STROKE}
        points={pointList('cumulativeAdded')}
      />
      <polyline
        fill="none"
        stroke="var(--diff-removed)"
        {...CURVE_STROKE}
        points={pointList('cumulativeRemoved')}
      />
      {steps.map((step, index) => {
        const active = index === selectedIndex
        const radius = active ? 3.2 : 2
        return (
          <g key={step.turnKey}>
            <circle
              cx={getX(index)}
              cy={getY(step.cumulativeAdded)}
              r={radius}
              fill="var(--diff-added)"
            />
            <circle
              cx={getX(index)}
              cy={getY(step.cumulativeRemoved)}
              r={radius}
              fill="var(--diff-removed)"
            />
            {active ? (
              <>
                <circle cx={getX(index)} cy={getY(step.cumulativeAdded)} {...SELECTED_RING} />
                <circle cx={getX(index)} cy={getY(step.cumulativeRemoved)} {...SELECTED_RING} />
              </>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}
