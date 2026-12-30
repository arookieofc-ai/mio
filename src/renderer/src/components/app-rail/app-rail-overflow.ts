/** One rail button (28px) plus its 10px gap; two groups with 20px between them use exactly one slot per button. */
export const APP_RAIL_SLOT_PX = 38

/** Whole slots that fit in the toolbar's content height (padding already excluded). */
export function appRailSlotCapacity(contentHeightPx: number, buttonSize?: number): number {
  const slot = buttonSize ? buttonSize + 10 : APP_RAIL_SLOT_PX
  return Math.max(0, Math.floor(contentHeightPx / slot))
}

export type AppRailPartition = {
  /** Destinations kept on the rail, from the top; the rest go into More in order. */
  shownDestinations: number
  /** The "…" slot is More (folded items plus Customize) rather than Customize alone. */
  more: boolean
}

/** Keep the first icon visible and reserve space for the controls assigned to this side. */
export function partitionAppRail(
  destinationCount: number,
  capacity: number,
  pinned = { account: true, customize: true }
): AppRailPartition {
  const slots = capacity - 1 - Number(pinned.account)
  if (destinationCount + Number(pinned.customize) <= slots) {
    return { shownDestinations: destinationCount, more: false }
  }
  // A folded rail needs More even when Customize lives on the other side.
  const shownDestinations = Math.max(0, slots - 1)
  return { shownDestinations, more: shownDestinations < destinationCount }
}

/**
 * Partitions a unified AppRail list (entries + docked activity-bar tools) into visible rail items and folded More
 * items. When height is tight, AppRail entries fold from the bottom up before docked tools so workspace tools
 * (Explorer, Source Control, Checks, etc.) stay reachable on the rail in their unified positions.
 */
export function partitionUnifiedAppRailItems<T extends { kind: 'entry' | 'tool' }>(
  items: readonly T[],
  capacity: number,
  pinned?: { account: boolean; customize: boolean }
): { visible: T[]; folded: T[]; more: boolean } {
  const partition = partitionAppRail(Math.max(0, items.length - 1), capacity, pinned)
  if (!partition.more) {
    return { visible: [...items], folded: [], more: false }
  }
  const toFold = items.length - 1 - partition.shownDestinations
  const foldedIndices = new Set<number>()
  for (let index = items.length - 1; index >= 1 && foldedIndices.size < toFold; index -= 1) {
    if (items[index].kind === 'entry') {
      foldedIndices.add(index)
    }
  }
  for (let index = items.length - 1; index >= 1 && foldedIndices.size < toFold; index -= 1) {
    if (!foldedIndices.has(index)) {
      foldedIndices.add(index)
    }
  }
  const visible: T[] = []
  const folded: T[] = []
  for (let index = 0; index < items.length; index += 1) {
    if (foldedIndices.has(index)) {
      folded.push(items[index])
    } else {
      visible.push(items[index])
    }
  }
  return { visible, folded, more: folded.length > 0 }
}
