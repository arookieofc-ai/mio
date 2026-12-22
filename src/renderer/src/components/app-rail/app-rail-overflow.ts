/** One rail button (28px) plus its 10px gap; two groups with 20px between them use exactly one slot per button. */
export const APP_RAIL_SLOT_PX = 38

/** Whole slots that fit in the toolbar's content height (padding already excluded). */
export function appRailSlotCapacity(contentHeightPx: number): number {
  return Math.max(0, Math.floor(contentHeightPx / APP_RAIL_SLOT_PX))
}

export type AppRailPartition = {
  /** Destinations kept on the rail, from the top; the rest go into More in order. */
  shownDestinations: number
  /** The "…" slot is More (folded items plus Customize) rather than Customize alone. */
  more: boolean
}

/**
 * Fit Workspaces, the destinations, the "…" slot and the account button into `capacity` slots. The "…" slot is
 * Customize when everything fits; otherwise it becomes More (which also holds Customize) and destinations fold into it
 * from the bottom of the top group up. Workspaces, "…" and the account button always stay (the floor); the account
 * button never folds, and the rail never scrolls.
 */
export function partitionAppRail(destinationCount: number, capacity: number): AppRailPartition {
  if (1 + destinationCount + 1 + 1 <= capacity) {
    return { shownDestinations: destinationCount, more: false }
  }
  const shownDestinations = Math.min(destinationCount, Math.max(0, capacity - 3))
  // Nothing folded (no destinations to fold) keeps the slot as Customize.
  return { shownDestinations, more: shownDestinations < destinationCount }
}

/**
 * Partitions a unified AppRail list (entries + docked activity-bar tools) into visible rail items and folded More
 * items. When height is tight, AppRail entries fold from the bottom up before docked tools so workspace tools
 * (Explorer, Source Control, Checks, etc.) stay reachable on the rail in their unified positions.
 */
export function partitionUnifiedAppRailItems<T extends { kind: 'entry' | 'tool' }>(
  items: readonly T[],
  capacity: number
): { visible: T[]; folded: T[]; more: boolean } {
  const partition = partitionAppRail(Math.max(0, items.length - 1), capacity)
  const maxShown = Math.min(items.length, 1 + partition.shownDestinations)
  if (!partition.more || maxShown >= items.length) {
    return { visible: [...items], folded: [], more: false }
  }
  const toFold = items.length - maxShown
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
