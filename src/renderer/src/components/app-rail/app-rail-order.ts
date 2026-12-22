import { APP_RAIL_BOTS_DOCK_ID, activityBarSideStorageKey } from '@/app-shell/workspace-docking'
import {
  arrangeActivityItems,
  mergeActivityOrder
} from '@/components/right-sidebar/activity-bar/activity-bar-arrangement'
import { APP_RAIL_DESTINATION_IDS } from './app-rail-layout'

export const APP_RAIL_DRAG_PREFIX = 'app-rail:'
export const APP_RAIL_TOOL_ORDER_PREFIX = 'tool:'

export const DEFAULT_APP_RAIL_ORDER = [
  'workspaces',
  'chat',
  'workbench',
  'bots',
  'agents',
  ...APP_RAIL_DESTINATION_IDS
] as const

export type AppRailOrderableId = (typeof DEFAULT_APP_RAIL_ORDER)[number]

const ORDERABLE_ID_BY_NAME: ReadonlyMap<string, AppRailOrderableId> = new Map(
  DEFAULT_APP_RAIL_ORDER.map((id) => [id, id])
)

export function appRailDragId(id: AppRailOrderableId): string {
  return `${APP_RAIL_DRAG_PREFIX}${id}`
}

export function appRailToolOrderKey(id: string, isBotSurface = false): string {
  return `${APP_RAIL_TOOL_ORDER_PREFIX}${activityBarSideStorageKey(id, isBotSurface)}`
}

export function isAppRailToolOrderKey(key: string): boolean {
  return key.startsWith(APP_RAIL_TOOL_ORDER_PREFIX)
}

export function parseAppRailDragId(
  id: string | number | null | undefined
): AppRailOrderableId | null {
  if (typeof id !== 'string' || !id.startsWith(APP_RAIL_DRAG_PREFIX)) {
    return null
  }
  return ORDERABLE_ID_BY_NAME.get(id.slice(APP_RAIL_DRAG_PREFIX.length)) ?? null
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

export type UnifiedAppRailItem<TEntry extends AppRailOrderableId, TTool extends { id: string }> =
  | { kind: 'entry'; id: TEntry; orderKey: TEntry; dragId: string }
  | { kind: 'tool'; id: TTool['id']; orderKey: string; dragId: TTool['id']; tool: TTool }

/**
 * Arranges AppRail entries and docked activity-bar tools into one unified rail order.
 * Saved tool positions stay wherever the user dragged them (including above Workspaces);
 * unsaved tools append after AppRail entries in their activity-bar order.
 */
export function arrangeUnifiedAppRailItems<
  TEntry extends AppRailOrderableId,
  TTool extends { id: string }
>(
  entries: readonly TEntry[],
  tools: readonly TTool[],
  savedOrder: readonly string[],
  isBotSurface = false
): UnifiedAppRailItem<TEntry, TTool>[] {
  const entrySet = new Set<AppRailOrderableId>(entries)
  type ArrangementEntry = {
    id: string
    pluginKey?: string
    item: UnifiedAppRailItem<TEntry, TTool>
  }
  const defaultEntries: ArrangementEntry[] = DEFAULT_APP_RAIL_ORDER.filter((id): id is TEntry =>
    entrySet.has(id)
  ).map((id) => ({
    id,
    item: {
      kind: 'entry' as const,
      id,
      orderKey: id,
      dragId: appRailDragId(id)
    }
  }))
  const defaultTools: ArrangementEntry[] = tools.map((tool) => {
    const orderKey = appRailToolOrderKey(tool.id, isBotSurface)
    return {
      id: orderKey,
      // Treat unsaved tools like plugins so they append after AppRail entries instead of anchoring to the last entry.
      pluginKey: APP_RAIL_TOOL_ORDER_PREFIX,
      item: {
        kind: 'tool' as const,
        id: tool.id,
        orderKey,
        dragId: tool.id,
        tool
      }
    }
  })
  return arrangeActivityItems([...defaultEntries, ...defaultTools], [...savedOrder]).map(
    (entry) => entry.item
  )
}

/** Moves `fromId` to `toId`'s slot among visible entries, keeping hidden/folded entries in place. */
export function reorderAppRailOrder(
  visibleIds: readonly string[],
  savedOrder: readonly string[],
  fromId: string,
  toId: string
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

/** Places an external entry (e.g. Bots or a tool dragged from the opposite rail) at `targetId`'s slot, or at the end when omitted. */
export function placeAppRailOrder(
  visibleIds: readonly string[],
  savedOrder: readonly string[],
  itemId: string,
  targetId?: string
): string[] {
  const withoutItem = visibleIds.filter((id) => id !== itemId)
  const merged = mergeActivityOrder(
    savedOrder.filter((id) => id !== itemId),
    withoutItem
  )
  const targetIndex = targetId !== undefined ? merged.indexOf(targetId) : -1
  const insertAt = targetIndex === -1 ? merged.length : targetIndex
  const next = [...merged]
  next.splice(insertAt, 0, itemId)
  return next
}

/** Extracts ordered tool IDs for a set of rail tool items from a unified `appRailOrder`. */
export function extractOrderedRailToolIds(
  unifiedOrder: readonly string[],
  toolIds: readonly string[],
  isBotSurface = false
): string[] {
  const idByKey = new Map(toolIds.map((id) => [appRailToolOrderKey(id, isBotSurface), id]))
  const ordered: string[] = []
  for (const key of unifiedOrder) {
    const id = idByKey.get(key)
    if (id !== undefined) {
      ordered.push(id)
      idByKey.delete(key)
    }
  }
  return [...ordered, ...idByKey.values()]
}
