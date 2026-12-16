import { keepLongestIncreasing } from '../../collections/longest-increasing-subsequence'
import type { Tab } from './tab-types'

type PinnedTab = Pick<Tab, 'id' | 'isPinned'>

export function filterRecentTabIds(recent: readonly string[], order: readonly string[]): string[] {
  if (recent.length <= 4 || order.length <= 8) {
    return recent.filter((id) => order.includes(id))
  }
  const members = new Set(order)
  return recent.filter((id) => members.has(id))
}

export function dedupeTabOrder(tabIds: string[]): string[] {
  const seen = new Set<string>()
  const deduped: string[] = []
  for (const tabId of tabIds) {
    if (seen.has(tabId)) {
      continue
    }
    seen.add(tabId)
    deduped.push(tabId)
  }
  return deduped
}

function sameOtherTabs(from: readonly string[], to: readonly string[], tabId: string): boolean {
  const source = from.indexOf(tabId)
  const target = to.indexOf(tabId)
  if (source === -1 || target === -1 || from.length !== to.length) {
    return false
  }
  for (let index = 0; index < from.length - 1; index++) {
    if (from[index < source ? index : index + 1] !== to[index < target ? index : index + 1]) {
      return false
    }
  }
  return true
}

function earliestProjectedAnchors(
  visible: readonly string[],
  positions: ReadonlyMap<string, number>,
  movingTabId: string
): Set<string> {
  const reversed = visible.toReversed()
  const kept = keepLongestIncreasing(
    reversed.map((id) => (id === movingTabId ? undefined : -positions.get(id)!))
  )
  return new Set(reversed.filter((_, index) => kept[index] !== undefined))
}

/** A projected reorder changes current placement without replacing omitted canonical members. */
export function reorderProjectedTabOrder(
  order: string[],
  requestedOrder: readonly string[],
  movingTabId: string
): string[] {
  const currentIds = new Set(order)
  const requested = requestedOrder.filter((id) => currentIds.has(id))
  const positions = new Map(requested.map((id, index) => [id, index]))
  const visible = order.filter((id) => positions.has(id))
  if (visible.every((id, index) => id === requested[index])) {
    return order
  }
  const unique = visible.length === positions.size && requested.length === positions.size
  const anchors =
    unique && sameOtherTabs(visible, requested, movingTabId)
      ? null
      : earliestProjectedAnchors(visible, positions, movingTabId)
  const isAnchor = (id: string): boolean => (anchors ? anchors.has(id) : id !== movingTabId)
  if (unique) {
    const reordered: string[] = []
    let next = 0
    for (const id of order) {
      const position = positions.get(id)
      if (position === undefined) {
        reordered.push(id)
      } else if (isAnchor(id)) {
        while (next <= position) {
          reordered.push(requested[next++])
        }
      }
    }
    while (next < requested.length) {
      reordered.push(requested[next++])
    }
    return reordered
  }
  const result = order.filter((id) => !positions.has(id) || isAnchor(id))
  let successor: string | undefined
  for (const id of requested.toReversed()) {
    if (!isAnchor(id)) {
      result.splice(successor === undefined ? result.length : result.indexOf(successor), 0, id)
    }
    successor = id
  }
  return result
}

export function partitionPinnedTabOrder(
  tabOrder: string[],
  tabs: readonly PinnedTab[],
  movingTabId: string
): string[] {
  const tabById = new Map(tabs.map((tab) => [tab.id, tab]))
  const withoutMoving = dedupeTabOrder(tabOrder).filter((id) => id !== movingTabId)
  const pinnedIds = withoutMoving.filter((id) => tabById.get(id)?.isPinned)
  const unpinnedIds = withoutMoving.filter((id) => !tabById.get(id)?.isPinned)
  return [...pinnedIds, movingTabId, ...unpinnedIds]
}

export function applyTabOrderSortValues(tabs: Tab[], tabOrder: string[]): Tab[] {
  const orderMap = new Map(tabOrder.map((id, index) => [id, index]))
  return tabs.map((tab) => {
    const sortOrder = orderMap.get(tab.id)
    return sortOrder === undefined || sortOrder === tab.sortOrder ? tab : { ...tab, sortOrder }
  })
}

/** Insert after an anchor only within the same pin partition; otherwise append within the new tab’s partition, preserving sibling order. */
export function insertTabIdIntoOrder(
  tabOrder: readonly string[],
  tabs: readonly PinnedTab[],
  tabId: string,
  isPinned: boolean,
  anchorTabId?: string
): string[] {
  const tabById = new Map(tabs.map((tab) => [tab.id, tab]))
  const order = dedupeTabOrder([...tabOrder]).filter((id) => id !== tabId)
  const firstUnpinnedIndex = order.findIndex((id) => !tabById.get(id)?.isPinned)
  const pinnedPrefixEnd = firstUnpinnedIndex === -1 ? order.length : firstUnpinnedIndex
  const anchorIndex = anchorTabId ? order.indexOf(anchorTabId) : -1
  const anchorIsPinned = anchorIndex !== -1 && tabById.get(order[anchorIndex])?.isPinned === true
  let index = isPinned ? pinnedPrefixEnd : order.length
  if (anchorIndex !== -1) {
    index = anchorIsPinned === isPinned ? anchorIndex + 1 : pinnedPrefixEnd
  }
  order.splice(index, 0, tabId)
  return order
}

export function isReplaceablePreviewContentType(contentType: Tab['contentType']): boolean {
  return (
    contentType === 'editor' ||
    contentType === 'diff' ||
    contentType === 'conflict-review' ||
    contentType === 'check-details' ||
    contentType === 'git-graph'
  )
}

export function canReplacePreviewContentType(
  incomingContentType: Tab['contentType'],
  existingContentType: Tab['contentType']
): boolean {
  if (isReplaceablePreviewContentType(incomingContentType)) {
    return isReplaceablePreviewContentType(existingContentType)
  }
  return existingContentType === incomingContentType
}

export type TabOrderMove = { tabId: string; index: number }

/** Anchor against the window’s drawn order (null means first), so main-only tabs cannot shift the move (L193). */
export function tabOrderAnchor(order: readonly string[], index: number): string | null | undefined {
  return index <= 0 ? null : order[index - 1]
}

/** Emit one move for a single-tab change, otherwise moves per misplaced slot; refuse different membership with no moves. */
export function tabOrderMoves(from: readonly string[], to: readonly string[]): TabOrderMove[] {
  if (from.length !== to.length) {
    return []
  }
  const first = from.findIndex((id, index) => id !== to[index])
  if (first === -1) {
    return []
  }
  const remaining = new Set(from)
  if (remaining.size !== from.length) {
    return []
  }
  if (sameOtherTabs(from, to, to[first])) {
    return [{ tabId: to[first], index: first }]
  }
  if (sameOtherTabs(from, to, from[first])) {
    return [{ tabId: from[first], index: to.indexOf(from[first]) }]
  }

  const pending = remaining.values()
  let current = pending.next().value
  const moves: TabOrderMove[] = []
  for (const [index, tabId] of to.entries()) {
    if (!remaining.delete(tabId)) {
      return []
    }
    if (current === tabId) {
      current = pending.next().value
    } else {
      moves.push({ tabId, index })
    }
  }
  return moves
}
