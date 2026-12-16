import { moveWorktreeIdsWithinGroup } from './worktree-manual-order'
import { getSortedWorktreeRankIndex } from '../listing/visible-worktree-indexes'

export type WorktreeDragPreviewRect = {
  worktreeId: string
  groupIndex: number
  top: number
  bottom: number
  layoutBottom?: number
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function getFallbackStride(rects: readonly WorktreeDragPreviewRect[], defaultGap: number): number {
  const sortedRects = [...rects].sort((a, b) => a.groupIndex - b.groupIndex)
  const strides: number[] = []
  for (let index = 1; index < sortedRects.length; index++) {
    const previous = sortedRects[index - 1]!
    const current = sortedRects[index]!
    const indexDelta = current.groupIndex - previous.groupIndex
    if (indexDelta > 0) {
      strides.push((current.top - previous.top) / indexDelta)
    }
  }
  if (strides.length > 0) {
    strides.sort((a, b) => a - b)
    return strides[Math.floor(strides.length / 2)]!
  }
  const firstRect = sortedRects[0]
  return firstRect ? firstRect.bottom - firstRect.top + defaultGap : 0
}

function getFallbackGap(rects: readonly WorktreeDragPreviewRect[], defaultGap: number): number {
  const sortedRects = [...rects].sort((a, b) => a.groupIndex - b.groupIndex)
  const gaps: number[] = []
  for (let index = 1; index < sortedRects.length; index++) {
    const previous = sortedRects[index - 1]!
    const current = sortedRects[index]!
    if (current.groupIndex === previous.groupIndex + 1) {
      gaps.push(Math.max(0, current.top - previous.bottom))
    }
  }
  if (gaps.length === 0) {
    return defaultGap
  }
  gaps.sort((a, b) => a - b)
  return gaps[Math.floor(gaps.length / 2)]!
}

function getPreviewLayoutDraggedIds(
  groupIds: readonly string[],
  draggedIds: readonly string[],
  draggingWorktreeId?: string | null
): readonly string[] {
  if (draggedIds.length <= 1) {
    return draggedIds
  }
  const draggedSet = new Set(draggedIds)
  if (
    draggingWorktreeId &&
    draggedSet.has(draggingWorktreeId) &&
    groupIds.includes(draggingWorktreeId)
  ) {
    return [draggingWorktreeId]
  }
  const firstVisibleDraggedId = groupIds.find((id) => draggedSet.has(id))
  return firstVisibleDraggedId ? [firstVisibleDraggedId] : draggedIds.slice(0, 1)
}

export type WorktreeDragPreviewLayout = {
  offsets: Map<string, number>
  // Insertion slot in rect coordinates, or null for no-op; the indicator must match the opened gap.
  placeholderTop: number | null
}

type PreviewArgs = {
  groupIds: readonly string[]
  draggedIds: readonly string[]
  draggingWorktreeId?: string | null
  draggedPreviewHeight?: number | null
  fallbackGap?: number
  dropIndex: number
  rects: readonly WorktreeDragPreviewRect[]
}

function previewSource(args: PreviewArgs, ranks: ReadonlyMap<string, number>, drop: number) {
  if (args.draggedIds.length === 1) {
    return ranks.get(args.draggedIds[0])
  }
  const selected = new Set<number>()
  let first = args.groupIds.length
  let last = -1
  for (const id of args.draggedIds) {
    const rank = ranks.get(id)
    if (rank !== undefined) {
      selected.add(rank)
      first = Math.min(first, rank)
      last = Math.max(last, rank)
    }
  }
  if (!selected.size || (last - first + 1 === selected.size && drop >= first && drop <= last + 1)) {
    return undefined
  }
  const active = args.draggingWorktreeId ? ranks.get(args.draggingWorktreeId) : undefined
  return active !== undefined && selected.has(active) ? active : first
}

function previewOrder(args: PreviewArgs, ranks: ReadonlyMap<string, number>) {
  if (ranks.size === args.groupIds.length && !ranks.has('') && Number.isInteger(args.dropIndex)) {
    const drop = Math.max(0, Math.min(args.groupIds.length, args.dropIndex))
    const from = previewSource(args, ranks, drop)
    if (from === undefined) {
      return null
    }
    const to = drop > from ? drop - 1 : drop
    if (from === to) {
      return null
    }
    const nextIndex = (key: string) => {
      const index = ranks.get(key)!
      if (index === from) {
        return to
      }
      const remaining = index > from ? index - 1 : index
      return remaining >= to ? remaining + 1 : remaining
    }
    return { id: args.groupIds[from], nextIndex, from }
  }
  const committedNextIds = moveWorktreeIdsWithinGroup(
    args.groupIds,
    args.draggedIds,
    args.dropIndex
  )
  if (arraysEqual(committedNextIds, args.groupIds)) {
    return null
  }

  // Advertise large-batch insertion without opening a gap that makes the whole sidebar jump.
  const layoutDraggedIds = getPreviewLayoutDraggedIds(
    args.groupIds,
    args.draggedIds,
    args.draggingWorktreeId
  )
  const nextIds = moveWorktreeIdsWithinGroup(args.groupIds, layoutDraggedIds, args.dropIndex)
  if (arraysEqual(nextIds, args.groupIds)) {
    return null
  }
  return { id: layoutDraggedIds[0] ?? null, nextIds }
}

function advanceUnmeasured(top: number, stride: number, count: number): number {
  if (count === 0) {
    return top
  }
  const distance = stride * count
  if (
    Number.isSafeInteger(top) &&
    Number.isSafeInteger(stride) &&
    Number.isSafeInteger(distance) &&
    Number.isSafeInteger(top + distance)
  ) {
    return top + distance
  }
  for (let index = 0; index < count; index++) {
    top += stride
  }
  return top
}

export function buildWorktreeDragPreviewOffsets(args: PreviewArgs): WorktreeDragPreviewLayout {
  const ranks = getSortedWorktreeRankIndex(args.groupIds)
  const order = previewOrder(args, ranks)
  if (!order) {
    return { offsets: new Map(), placeholderTop: null }
  }
  const rects = args.rects.map((rect) => ({ ...rect, bottom: rect.layoutBottom ?? rect.bottom }))
  const rectById = new Map<string, WorktreeDragPreviewRect>()
  for (const rect of rects) {
    if (ranks.has(rect.worktreeId)) {
      rectById.set(rect.worktreeId, rect)
    }
  }

  const defaultGap =
    typeof args.fallbackGap === 'number' &&
    Number.isFinite(args.fallbackGap) &&
    args.fallbackGap >= 0
      ? args.fallbackGap
      : 0
  const fallbackStride = getFallbackStride(rects, defaultGap)
  const fallbackGap = getFallbackGap(rects, defaultGap)
  const groupRects = order.nextIndex
    ? [...rectById.values()].sort(
        (left, right) => ranks.get(left.worktreeId)! - ranks.get(right.worktreeId)!
      )
    : args.groupIds.flatMap((id) => {
        const rect = rectById.get(id)
        return rect ? [rect] : []
      })
  const fallbackHeight = Math.max(0, fallbackStride - fallbackGap)
  const gapAfterById = new Map<string, number>()
  for (let index = 0; index < groupRects.length; index++) {
    const rect = groupRects[index]!
    const nextRect = groupRects[index + 1]
    gapAfterById.set(
      rect.worktreeId,
      nextRect?.groupIndex === rect.groupIndex + 1
        ? Math.max(0, nextRect.top - rect.bottom)
        : fallbackGap
    )
  }

  const previewDraggedId = order.id
  const draggedPreviewHeight =
    previewDraggedId === args.draggingWorktreeId &&
    typeof args.draggedPreviewHeight === 'number' &&
    Number.isFinite(args.draggedPreviewHeight) &&
    args.draggedPreviewHeight > 0
      ? args.draggedPreviewHeight
      : null
  const getHeight = (id: string): number => {
    const rect = rectById.get(id)
    if (rect) {
      return rect.bottom - rect.top
    }
    return id === previewDraggedId && draggedPreviewHeight !== null
      ? draggedPreviewHeight
      : fallbackHeight
  }
  const getStride = (id: string): number => getHeight(id) + (gapAfterById.get(id) ?? fallbackGap)

  const firstGroupRect = groupRects[0]
  let baseTop = firstGroupRect?.top ?? 0
  const unmeasuredStride = fallbackHeight + fallbackGap
  if (
    firstGroupRect &&
    order.nextIndex &&
    firstGroupRect.groupIndex === ranks.get(firstGroupRect.worktreeId)
  ) {
    const count = firstGroupRect.groupIndex
    if (order.from < count) {
      baseTop = advanceUnmeasured(baseTop, -unmeasuredStride, order.from)
      baseTop -= getStride(order.id)
      baseTop = advanceUnmeasured(baseTop, -unmeasuredStride, count - order.from - 1)
    } else {
      baseTop = advanceUnmeasured(baseTop, -unmeasuredStride, count)
    }
  } else if (firstGroupRect) {
    // Virtualized leading rows are unmounted; recover the full-list origin from the first rendered row.
    for (let index = 0; index < firstGroupRect.groupIndex; index++) {
      const id = args.groupIds[index]
      if (id) {
        baseTop -= getStride(id)
      }
    }
  }

  const targetTopById = new Map<string, number>()
  let nextTop = baseTop
  if (order.nextIndex) {
    const { nextIndex, id } = order
    const measured = [...rectById.keys()]
    if (!rectById.has(id)) {
      measured.push(id)
    }
    measured.sort((left, right) => nextIndex(left) - nextIndex(right))
    let cursor = 0
    for (const key of measured) {
      const index = nextIndex(key)
      nextTop = advanceUnmeasured(nextTop, unmeasuredStride, index - cursor)
      targetTopById.set(key, nextTop)
      nextTop += getStride(key)
      cursor = index + 1
    }
  } else {
    for (const id of order.nextIds) {
      targetTopById.set(id, nextTop)
      nextTop += getStride(id)
    }
  }

  const offsets = new Map<string, number>()
  for (const rect of rects) {
    if (rect.worktreeId === previewDraggedId) {
      continue
    }
    const top = targetTopById.get(rect.worktreeId)
    if (top === undefined) {
      continue
    }
    const offset = top - rect.top
    if (Math.abs(offset) >= 0.5) {
      offsets.set(rect.worktreeId, offset)
    }
  }
  return {
    offsets,
    placeholderTop: targetTopById.get(previewDraggedId ?? '') ?? null
  }
}
