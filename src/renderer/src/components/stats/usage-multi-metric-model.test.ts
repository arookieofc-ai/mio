import { describe, expect, it } from 'vitest'
import {
  USAGE_MULTI_METRIC_CHART_HEIGHT,
  USAGE_MULTI_METRIC_PAD_TOP,
  buildUsageMultiMetricAreaSegments,
  buildUsageMultiMetricSegments
} from './usage-multi-metric-geometry'
import {
  buildUsageMultiMetricProjection,
  sumFullyReported,
  toggleUsageMultiMetric,
  type UsageMultiMetricDayInput
} from './usage-multi-metric-model'

const days: UsageMultiMetricDayInput[] = [
  {
    day: '2026-03-02',
    totalTokens: 100,
    cachedTokens: 40,
    activityCount: 2,
    estimatedCostUsd: 1
  },
  {
    day: '2026-03-01',
    totalTokens: 300,
    cachedTokens: 120,
    activityCount: 4,
    estimatedCostUsd: 3
  },
  {
    day: '2026-03-03',
    totalTokens: 200,
    cachedTokens: null,
    activityCount: null,
    estimatedCostUsd: null
  }
]

describe('buildUsageMultiMetricProjection', () => {
  it('sorts days and normalizes each series independently against its own bounds', () => {
    const projection = buildUsageMultiMetricProjection(days)

    expect(projection.days).toEqual(['2026-03-01', '2026-03-02', '2026-03-03'])
    const total = projection.series.find((series) => series.key === 'total')
    expect(total?.min).toBe(100)
    expect(total?.max).toBe(300)
    expect(total?.points).toEqual([1, 0, 0.5])
    const cached = projection.series.find((series) => series.key === 'cached')
    expect(cached?.points).toEqual([1, 0, null])
    expect(cached?.available).toBe(true)
  })

  it('keeps missing days as gaps instead of bridging or fabricating zeroes', () => {
    const projection = buildUsageMultiMetricProjection(days)
    const cached = projection.series.find((series) => series.key === 'cached')
    const cost = projection.series.find((series) => series.key === 'cost')

    expect(cached?.points[2]).toBeNull()
    expect(cost?.points[2]).toBeNull()
    expect(projection.points[2].raw.cached).toBeNull()
    expect(projection.points[2].raw.total).toBe(200)
  })

  it('flattens a zero-range series to the midline rather than dividing by zero', () => {
    const projection = buildUsageMultiMetricProjection([
      {
        day: '2026-03-01',
        totalTokens: 500,
        cachedTokens: 5,
        activityCount: 1,
        estimatedCostUsd: 2
      },
      {
        day: '2026-03-02',
        totalTokens: 500,
        cachedTokens: 5,
        activityCount: 1,
        estimatedCostUsd: 2
      }
    ])

    for (const series of projection.series) {
      expect(series.points).toEqual([0.5, 0.5])
      expect(series.hasNonZero).toBe(true)
    }
    expect(projection.isEmpty).toBe(false)
  })

  it('omits an unavailable metric and reports an empty projection without inventing a series', () => {
    const tokensOnly = buildUsageMultiMetricProjection([
      {
        day: '2026-03-01',
        totalTokens: 10,
        cachedTokens: null,
        activityCount: null,
        estimatedCostUsd: null
      }
    ])
    expect(tokensOnly.series.find((series) => series.key === 'cost')?.available).toBe(false)
    expect(tokensOnly.visibleKeys).toEqual(['total'])

    expect(buildUsageMultiMetricProjection([])).toMatchObject({
      days: [],
      points: [],
      visibleKeys: [],
      isEmpty: true
    })
  })

  it('does not hide a series when the requested visibility narrows to one real metric', () => {
    const projection = buildUsageMultiMetricProjection(days, ['activity'])

    expect(projection.visibleKeys).toEqual(['activity'])
  })
})

describe('toggleUsageMultiMetric', () => {
  it('never removes the last visible series', () => {
    expect(toggleUsageMultiMetric(['total'], 'total')).toEqual(['total'])
    expect(toggleUsageMultiMetric(['total', 'cost'], 'cost')).toEqual(['total'])
    expect(toggleUsageMultiMetric(['total'], 'cached')).toEqual(['total', 'cached'])
  })
})

describe('sumFullyReported', () => {
  it('returns null when any provider is unpriced so a partial total is never shown', () => {
    expect(sumFullyReported([1, 2, 3])).toBe(6)
    expect(sumFullyReported([1, null, 3])).toBeNull()
    expect(sumFullyReported([])).toBe(0)
  })
})

describe('buildUsageMultiMetricSegments', () => {
  it('splits smooth Bezier runs across null gaps and keeps control points inside plot bounds', () => {
    const values = [0, 1, 0, 1, null, 0.2, 0.8, 0.5]
    const strokes = buildUsageMultiMetricSegments(values)
    const areas = buildUsageMultiMetricAreaSegments(values)

    expect(strokes).toHaveLength(2)
    expect(areas).toHaveLength(2)
    expect(strokes[0]).toContain('C')
    expect(areas[1]).toContain('Z')

    const maxY = USAGE_MULTI_METRIC_PAD_TOP + USAGE_MULTI_METRIC_CHART_HEIGHT
    for (const path of strokes) {
      for (const pair of path.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)) {
        const y = Number(pair[2])
        expect(y).toBeGreaterThanOrEqual(USAGE_MULTI_METRIC_PAD_TOP - 0.1)
        expect(y).toBeLessThanOrEqual(maxY + 0.1)
      }
    }
  })
})
