import type { CSSProperties } from 'react'
import { defaultRangeExtractor } from '@tanstack/react-virtual'
import type { Range, VirtualItem } from '@tanstack/react-virtual'
import { PINNED_GROUP_KEY } from '../../../../../../shared/sidebar-list/sections/group-keys'
import type { RenderRow } from '../listing/render-row'

export const GROUP_HEADER_ROW_HEIGHT = 28
// Why: HostSectionHeader wraps its h-8 (32px) card in pt-1 (4px), so the row is 36px.
export const HOST_HEADER_ROW_HEIGHT = 36
export const WORKTREE_SIDEBAR_VIRTUAL_ROW_GAP = 0
const SECONDARY_GROUP_HEADER_TOP_MARGIN = 4
const IMPORTED_WORKTREES_LINE_ROW_HEIGHT = 36
const PENDING_CREATION_ROW_HEIGHT = 56
const FOLDER_WORKSPACE_ROW_HEIGHT = 64

export function shouldUseHeaderTopSpacing(args: {
  rows: readonly RenderRow[]
  index: number
  firstHeaderIndex: number
}): boolean {
  const previousRenderRow = args.rows[args.index - 1]
  const followsCollapsedPinnedHeader =
    previousRenderRow?.type === 'header' && previousRenderRow.key === PINNED_GROUP_KEY
  return args.index !== args.firstHeaderIndex && !followsCollapsedPinnedHeader
}

export function estimateRenderRowSize(
  rows: readonly RenderRow[],
  index: number,
  firstHeaderIndex: number,
  _activeStickyHeaderIndex: number | null
): number {
  const row = rows[index]
  if (row?.type === 'host-header') {
    return (
      HOST_HEADER_ROW_HEIGHT +
      6 +
      (shouldUseHeaderTopSpacing({
        rows,
        index,
        firstHeaderIndex
      })
        ? SECONDARY_GROUP_HEADER_TOP_MARGIN
        : 0)
    )
  }
  if (row?.type === 'header') {
    return (
      GROUP_HEADER_ROW_HEIGHT +
      6 +
      (shouldUseHeaderTopSpacing({
        rows,
        index,
        firstHeaderIndex
      })
        ? SECONDARY_GROUP_HEADER_TOP_MARGIN
        : 0)
    )
  }
  if (row?.type === 'imported-worktrees-card' || row?.type === 'new-external-worktrees-inbox') {
    return IMPORTED_WORKTREES_LINE_ROW_HEIGHT + 6
  }
  if (row?.type === 'pending-creation') {
    return PENDING_CREATION_ROW_HEIGHT + 6
  }
  if (row?.type === 'folder-workspace') {
    return FOLDER_WORKSPACE_ROW_HEIGHT
  }
  return 116
}

export function getVirtualRowTransform(start: number): string {
  return `translateY(${start}px)`
}

export function getVirtualRowIndex(element: Element): number | null {
  const index = Number.parseInt(element.getAttribute('data-index') ?? '', 10)
  return Number.isNaN(index) ? null : index
}

export function getVirtualRowKey(element: Element): string | null {
  return element.getAttribute('data-worktree-virtual-row-key')
}

export function getWorktreeVirtualRowTransform(start: number, previewOffset: number): string {
  const base = getVirtualRowTransform(start)
  return previewOffset === 0 ? base : `${base} translateY(${previewOffset}px)`
}

type VirtualRowElementCache<TElement extends Element> = {
  elementsCache: Map<unknown, TElement>
  measureElement: (node: TElement | null) => void
}

export function pruneStaleVirtualRowElementCache<TElement extends Element>({
  activeRowKeys,
  virtualizer
}: {
  activeRowKeys: Pick<ReadonlySet<string>, 'has'>
  virtualizer: VirtualRowElementCache<TElement>
}): void {
  virtualizer.measureElement(null)
  for (const [key, element] of virtualizer.elementsCache) {
    const rowKey = String(key)
    if (activeRowKeys.has(rowKey) || element.isConnected) {
      continue
    }
    // Drop disconnected measured nodes after TanStack cleanup so their React fibers cannot retain old card scopes.
    virtualizer.elementsCache.delete(key)
  }
}

type StickyHeaderIndexes = {
  all: readonly number[]
  hosts: readonly number[]
  groups: readonly number[]
}

export function getStickyHeaderIndexes(rows: readonly RenderRow[]): StickyHeaderIndexes {
  const all: number[] = []
  const hosts: number[] = []
  let groups: number[] | undefined
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    if (row.type === 'host-header') {
      groups ??= all.slice()
      hosts.push(index)
      all.push(index)
    } else if (row.type === 'header' && (row.projectGroupDepth ?? 0) === 0) {
      groups?.push(index)
      all.push(index)
    }
  }
  return { all, hosts, groups: groups ?? all }
}

// Keep pinned host height in sync with HostSectionHeader; its group tier pins one pixel up.
export const HOST_STICKY_PINNED_HEIGHT = HOST_HEADER_ROW_HEIGHT

/** Scroll offsets over which the next sticky header pushes a pinned one out of its slot. */
export type StickyPushRange = { start: number; end: number }

export type ActiveStickyIndexes = {
  /** Pinned host card (tier 1), or null outside host sections. */
  hostIndex: number | null
  /** Pinned group header (tier 2), offset below the host when one is pinned. */
  groupIndex: number | null
  hostPush: StickyPushRange | null
  groupPush: StickyPushRange | null
}

// Why: a scroll-driven animation (main.css) pushes the pinned header out on the compositor, with no per-scroll JS or React render.
export function getStickyHeaderRowProps(
  pinned: boolean,
  start: number,
  push: StickyPushRange | null
): { style?: CSSProperties; 'data-worktree-sticky-push'?: '' } {
  if (!pinned) {
    return { style: { transform: getVirtualRowTransform(start) } }
  }
  if (!push) {
    return {}
  }
  const style: CSSProperties & Record<`--${string}`, string> = {
    '--worktree-sticky-push-range': `${push.start}px ${push.end}px`,
    '--worktree-sticky-push': `${push.start - push.end}px`
  }
  return { style, 'data-worktree-sticky-push': '' }
}

function headerPositionAtOrBefore(indexes: readonly number[], row: number): number {
  let low = 0
  let high = indexes.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (indexes[middle] <= row) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low - 1
}

/** Keep the host pinned while groups hand off below it; without hosts, use a single sticky tier. */
export function getActiveStickyIndexesForScroll(args: {
  rangeStartIndex: number
  scrollOffset: number
  stickyHeaderIndexes: StickyHeaderIndexes
  virtualItems: readonly VirtualItem[]
}): ActiveStickyIndexes {
  const { hosts, groups } = args.stickyHeaderIndexes
  const { rangeStartIndex, virtualItems } = args

  const resolveWithHandoff = (
    candidates: readonly number[],
    pinnedOffset: number,
    host = -1,
    end = Number.POSITIVE_INFINITY
  ): number => {
    if (candidates.length === 0) {
      return -1
    }
    const offset = args.scrollOffset + pinnedOffset
    let position = headerPositionAtOrBefore(candidates, Math.min(rangeStartIndex, end - 1))
    // The group slot can reach a header before the viewport's range start does.
    for (const item of virtualItems) {
      if (item.index > rangeStartIndex && item.index < end && item.start <= offset) {
        const visible = headerPositionAtOrBefore(candidates, item.index)
        if (visible > position && candidates[visible] === item.index) {
          position = visible
        }
      }
    }
    const candidateIndex = candidates[position]
    if (position < 0 || candidateIndex <= host) {
      return -1
    }
    const candidate = virtualItems.find((item) => item.index === candidateIndex)
    const previous = candidates[position - 1]
    const fallback = host === -1 ? position : -1
    if (!candidate) {
      // Reveal may precede mounting; prefer previous measured stickies, and defer group pinning without geometry.
      return previous > host && virtualItems.some((item) => item.index === previous)
        ? position - 1
        : fallback
    }
    // Hand off when the incoming header reaches its pinned slot, including any host offset.
    if (offset >= candidate.start) {
      return position
    }
    // The first group stays in flow until it reaches the host’s lower edge; only hosts retain the legacy fallback.
    return previous > host ? position - 1 : fallback
  }

  const hostPosition = resolveWithHandoff(hosts, 0)
  const hostIndex = hosts[hostPosition] ?? null
  const groupPosition =
    hostIndex === null
      ? resolveWithHandoff(groups, 0)
      : resolveWithHandoff(groups, HOST_STICKY_PINNED_HEIGHT, hostIndex, hosts[hostPosition + 1])
  const groupIndex = groups[groupPosition] ?? null
  const nextHostIndex = hosts[hostPosition + 1] ?? null
  const nextGroupIndex = groups[groupPosition + 1]
  // An incoming host (z-30) paints over the pinned headers, leaving a strip of the outgoing label above it.
  // Incoming groups slide under the pinned tiers instead; pushing for them would expose the incoming group
  // under the host until a range render re-pins it.
  const pushBy = (nextHost: number | null, pinnedBottom: number) => {
    const next =
      nextHost === null ? undefined : virtualItems.find((item) => item.index === nextHost)
    return next ? { start: next.start - pinnedBottom, end: next.start } : null
  }
  const hostPush = pushBy(nextHostIndex, HOST_STICKY_PINNED_HEIGHT)
  const groupPush =
    groupIndex !== null &&
    nextHostIndex !== null &&
    (nextGroupIndex === undefined || nextHostIndex < nextGroupIndex)
      ? pushBy(
          nextHostIndex,
          (hostIndex !== null ? HOST_STICKY_PINNED_HEIGHT : 0) + GROUP_HEADER_ROW_HEIGHT
        )
      : null
  return { hostIndex, groupIndex, hostPush, groupPush }
}

export function getActiveStickyHeaderIndex(
  stickyHeaderIndexes: readonly number[],
  rangeStartIndex: number
): number | null {
  return stickyHeaderIndexes[headerPositionAtOrBefore(stickyHeaderIndexes, rangeStartIndex)] ?? null
}

export function getPreviousStickyHeaderIndex(
  stickyHeaderIndexes: readonly number[],
  headerIndex: number
): number | null {
  const currentPosition = headerPositionAtOrBefore(stickyHeaderIndexes, headerIndex)
  if (currentPosition <= 0 || stickyHeaderIndexes[currentPosition] !== headerIndex) {
    return null
  }
  return stickyHeaderIndexes[currentPosition - 1] ?? null
}

export function extractWorktreeVirtualRowIndexes(args: {
  range: Range
  stickyHeaderIndexes: StickyHeaderIndexes
}): number[] {
  const { all, hosts } = args.stickyHeaderIndexes
  const indexes = defaultRangeExtractor(args.range)
  const active = headerPositionAtOrBefore(all, args.range.startIndex)
  if (active < 0) {
    return indexes
  }
  if (all[active] < indexes[0]) {
    indexes.unshift(all[active])
  }
  if (active > 0 && all[active - 1] < indexes[0]) {
    indexes.unshift(all[active - 1])
  }
  // Keep the pinned host mounted even when it is far above the visible group range.
  const activeHost = getActiveStickyHeaderIndex(hosts, args.range.startIndex)
  if (activeHost !== null && activeHost < indexes[0]) {
    indexes.unshift(activeHost)
  }
  return indexes
}

export function getActiveStickyHeaderIndexForScroll(args: {
  rangeStartIndex: number
  scrollOffset: number
  stickyHeaderIndexes: readonly number[]
  virtualItems: readonly VirtualItem[]
}): number | null {
  const candidateIndex = getActiveStickyHeaderIndex(args.stickyHeaderIndexes, args.rangeStartIndex)
  if (candidateIndex === null) {
    return null
  }

  const candidate = args.virtualItems.find((item) => item.index === candidateIndex)
  if (!candidate) {
    return candidateIndex
  }

  // Pin as the header reaches the top; waiting for its spacer would leave the previous header covering it.
  if (args.scrollOffset >= candidate.start) {
    return candidateIndex
  }

  return getPreviousStickyHeaderIndex(args.stickyHeaderIndexes, candidateIndex) ?? candidateIndex
}
