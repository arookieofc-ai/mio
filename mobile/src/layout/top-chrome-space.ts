import type { ReservedRect } from '../../modules/mio-reserved-regions/src'
import { longestUnoccludedSpan } from './longest-unoccluded-span'

/** A header can share a top strip only when the system reports its full edge obstruction. */
export function topChromeSpace(
  frame: ReservedRect | null,
  topInset: number,
  occlusions: readonly ReservedRect[]
): { left: number; right: number; minHeight: number } | null {
  if (!frame || topInset <= 0 || frame.width <= 0) {
    return null
  }
  const end = frame.x + frame.width
  const obstacles = occlusions.filter(
    (rect) =>
      rect.width > 0 &&
      rect.height > 0 &&
      rect.x < end &&
      rect.x + rect.width > frame.x &&
      rect.y < frame.y + topInset &&
      rect.y + rect.height > frame.y
  )
  if (
    !obstacles.some(
      (rect) =>
        rect.y <= frame.y + 1 &&
        rect.y + rect.height >= frame.y + topInset - 1 &&
        (rect.x <= frame.x + 1 || rect.x + rect.width >= end - 1)
    )
  ) {
    return null
  }
  const blocked = obstacles.map((rect) => ({
    start: Math.max(frame.x, rect.x),
    end: Math.min(end, rect.x + rect.width)
  }))
  const best = longestUnoccludedSpan(blocked, frame.x, end)
  // Keep a usable tab strip; a camera island or full-width status bar cannot donate a header row.
  if (!best || best.end - best.start < 240) {
    return null
  }
  return { left: best.start - frame.x, right: end - best.end, minHeight: topInset }
}
