type Span = { start: number; end: number }

/** Sorts projected occlusions in place; the first of equally wide clear spans wins. */
export function longestUnoccludedSpan(spans: Span[], start: number, end: number): Span | null {
  let cursor = start
  let best: Span | null = null
  let width = 0
  for (const span of spans.sort((a, b) => a.start - b.start)) {
    const gap = span.start - cursor
    if (gap > width) {
      best = { start: cursor, end: span.start }
      width = gap
    }
    cursor = Math.max(cursor, span.end)
  }
  return end - cursor > width ? { start: cursor, end } : best
}
