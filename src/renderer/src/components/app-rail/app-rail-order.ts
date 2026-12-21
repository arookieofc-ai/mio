import { APP_RAIL_BOTS_DOCK_ID } from '@/app-shell/workspace-docking'
import {
  arrangeActivityItems,
  mergeActivityOrder
} from '@/components/right-sidebar/activity-bar/activity-bar-arrangement'
import { APP_RAIL_DESTINATION_IDS } from './app-rail-layout'

export const APP_RAIL_DRAG_PREFIX = 'app-rail:'

export const DEFAULT_APP_RAIL_ORDER = [
  'workspaces',
  'chat',
  'workbench',
  'bots',
  'agents',
  ...APP_RAIL_DESTINATION_IDS
] as const

export type AppRailOrderableId = (typeof DEFAULT_APP_RAIL_ORDER)[number]

const ORDERABLE_ID_SET: ReadonlySet<string> = new Set(DEFAULT_APP_RAIL_ORDER)

export function appRailDragId(id: AppRailOrderableId): string {
  return `${APP_RAIL_DRAG_PREFIX}${id}`
}

export function parseAppRailDragId(
  id: string | number | null | undefined
): AppRailOrderableId | null {
  if (typeof id !== 'string' || !id.startsWith(APP_RAIL_DRAG_PREFIX)) {
    return null
  }
  const candidate = id.slice(APP_RAIL_DRAG_PREFIX.length)
  return ORDERABLE_ID_SET.has(candidate) ? (candidate as AppRailOrderableId) : null
}

/** True for AppRail icons that only reorder within AppRail and never dock onto tool rails. */
export function isAppRailOrderOnlyDragId(id: string | number | null | undefined): boolean {
  const parsed = parseAppRailDragId(id)
  return parsed !== null && id !== APP_RAIL_BOTS_DOCK_ID
}

/** Orders active AppRail entries by saved order while anchoring unsaved entries in default order. */
export function arrangeAppRailEntries<T extends AppRailOrderableId>(
  entries: readonly T[],
  savedOrder: readonly string[]
): T[] {
  const entrySet = new Set<AppRailOrderableId>(entries)
  const inDefaultOrder = DEFAULT_APP_RAIL_ORDER.filter((id): id is T => entrySet.has(id)).map(
    (id) => ({ id })
  )
  return arrangeActivityItems(inDefaultOrder, [...savedOrder]).map((item) => item.id)
}

/** Moves `fromId` to `toId`'s slot among visible entries, keeping hidden/folded entries in place. */
export function reorderAppRailOrder(
  visibleIds: readonly AppRailOrderableId[],
  savedOrder: readonly string[],
  fromId: AppRailOrderableId,
  toId: AppRailOrderableId
): string[] | null {
  const from = visibleIds.indexOf(fromId)
  const to = visibleIds.indexOf(toId)
  if (from === -1 || to === -1 || from === to) {
    return null
  }
  const reordered = [...visibleIds]
  reordered.splice(from, 1)
  reordered.splice(to, 0, fromId)
  return mergeActivityOrder([...savedOrder], reordered)
}

/** Places an external AppRail entry (e.g. Bots returning from left dock) at `targetId`'s slot. */
export function placeAppRailOrder(
  visibleIds: readonly AppRailOrderableId[],
  savedOrder: readonly string[],
  itemId: AppRailOrderableId,
  targetId: AppRailOrderableId
): string[] {
  const withoutItem = visibleIds.filter((id) => id !== itemId)
  const merged = mergeActivityOrder(
    savedOrder.filter((id) => id !== itemId),
    withoutItem
  )
  const targetIndex = merged.indexOf(targetId)
  const insertAt = targetIndex === -1 ? merged.length : targetIndex
  const next = [...merged]
  next.splice(insertAt, 0, itemId)
  return next
}
