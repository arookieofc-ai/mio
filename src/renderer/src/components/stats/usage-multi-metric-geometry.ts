export const USAGE_MULTI_METRIC_VIEW_WIDTH = 560
export const USAGE_MULTI_METRIC_VIEW_HEIGHT = 176
export const USAGE_MULTI_METRIC_PAD_LEFT = 60
export const USAGE_MULTI_METRIC_PAD_RIGHT = 14
export const USAGE_MULTI_METRIC_PAD_TOP = 12
export const USAGE_MULTI_METRIC_PAD_BOTTOM = 26
export const USAGE_MULTI_METRIC_CHART_WIDTH =
  USAGE_MULTI_METRIC_VIEW_WIDTH - USAGE_MULTI_METRIC_PAD_LEFT - USAGE_MULTI_METRIC_PAD_RIGHT
export const USAGE_MULTI_METRIC_CHART_HEIGHT =
  USAGE_MULTI_METRIC_VIEW_HEIGHT - USAGE_MULTI_METRIC_PAD_TOP - USAGE_MULTI_METRIC_PAD_BOTTOM

const USAGE_MULTI_METRIC_MIN_Y = USAGE_MULTI_METRIC_PAD_TOP
const USAGE_MULTI_METRIC_MAX_Y = USAGE_MULTI_METRIC_PAD_TOP + USAGE_MULTI_METRIC_CHART_HEIGHT

type ChartPoint = {
  x: number
  y: number
}

type CurveRun = {
  path: string
  firstX: number
  lastX: number
}

function clampY(value: number): number {
  return Math.min(USAGE_MULTI_METRIC_MAX_Y, Math.max(USAGE_MULTI_METRIC_MIN_Y, value))
}

function buildMonotoneRunPath(points: readonly ChartPoint[]): CurveRun | null {
  const count = points.length
  if (count < 2) {
    return null
  }
  const first = points[0]
  const last = points[count - 1]
  if (count === 2) {
    return {
      path: `M${first.x.toFixed(1)},${first.y.toFixed(1)} L${last.x.toFixed(1)},${last.y.toFixed(1)}`,
      firstX: first.x,
      lastX: last.x
    }
  }

  const dx: number[] = []
  const slope: number[] = []
  for (let i = 0; i < count - 1; i += 1) {
    const spanX = Math.max(points[i + 1].x - points[i].x, 1e-6)
    dx.push(spanX)
    slope.push((points[i + 1].y - points[i].y) / spanX)
  }

  const tangent: number[] = Array.from({ length: count }, () => 0)
  tangent[0] = slope[0]
  tangent[count - 1] = slope[count - 2]
  for (let i = 1; i < count - 1; i += 1) {
    const prev = slope[i - 1]
    const next = slope[i]
    if (prev * next <= 0) {
      tangent[i] = 0
    } else {
      const w1 = 2 * dx[i] + dx[i - 1]
      const w2 = dx[i] + 2 * dx[i - 1]
      tangent[i] = (w1 + w2) / (w1 / prev + w2 / next)
    }
  }

  for (let i = 0; i < count - 1; i += 1) {
    const segSlope = slope[i]
    if (segSlope === 0) {
      tangent[i] = 0
      tangent[i + 1] = 0
      continue
    }
    const alpha = tangent[i] / segSlope
    const beta = tangent[i + 1] / segSlope
    const magSq = alpha * alpha + beta * beta
    if (magSq > 9) {
      const scale = 3 / Math.sqrt(magSq)
      tangent[i] = scale * alpha * segSlope
      tangent[i + 1] = scale * beta * segSlope
    }
  }

  const commands = [`M${first.x.toFixed(1)},${first.y.toFixed(1)}`]
  for (let i = 0; i < count - 1; i += 1) {
    const p0 = points[i]
    const p1 = points[i + 1]
    const third = dx[i] / 3
    const cp1x = p0.x + third
    const cp1y = clampY(p0.y + tangent[i] * third)
    const cp2x = p1.x - third
    const cp2y = clampY(p1.y - tangent[i + 1] * third)
    commands.push(
      `C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`
    )
  }

  return {
    path: commands.join(' '),
    firstX: first.x,
    lastX: last.x
  }
}

function buildRunPaths(values: readonly (number | null)[], width: number): CurveRun[] {
  const runs: CurveRun[] = []
  let current: ChartPoint[] = []
  const flush = (): void => {
    const run = buildMonotoneRunPath(current)
    if (run) {
      runs.push(run)
    }
    current = []
  }
  values.forEach((value, index) => {
    if (value === null) {
      flush()
      return
    }
    current.push({
      x: usageMultiMetricPointX(index, values.length, width),
      y: usageMultiMetricPointY(value)
    })
  })
  flush()
  return runs
}

export function usageMultiMetricPointX(index: number, count: number, width: number): number {
  return count > 1
    ? USAGE_MULTI_METRIC_PAD_LEFT + (index / (count - 1)) * width
    : USAGE_MULTI_METRIC_PAD_LEFT + width / 2
}

export function usageMultiMetricPointY(normalized: number): number {
  return (
    USAGE_MULTI_METRIC_PAD_TOP +
    (1 - Math.min(1, Math.max(0, normalized))) * USAGE_MULTI_METRIC_CHART_HEIGHT
  )
}

/**
 * Why: one smooth monotone curve per unbroken run; a null day ends the run so gaps never draw a
 * false bridge, and control points stay clamped inside the plot bounds.
 */
export function buildUsageMultiMetricSegments(
  values: readonly (number | null)[],
  width = USAGE_MULTI_METRIC_CHART_WIDTH
): string[] {
  return buildRunPaths(values, width).map((run) => run.path)
}

export function buildUsageMultiMetricAreaSegments(
  values: readonly (number | null)[],
  width = USAGE_MULTI_METRIC_CHART_WIDTH
): string[] {
  const baselineY = USAGE_MULTI_METRIC_MAX_Y.toFixed(1)
  return buildRunPaths(values, width).map(
    (run) =>
      `${run.path} L${run.lastX.toFixed(1)},${baselineY} L${run.firstX.toFixed(1)},${baselineY} Z`
  )
}
