import type { DragEndEvent } from '@dnd-kit/core'
import { useAppStore } from '@/store/index'
import { APP_RAIL_BOTS_DOCK_ID, selectBotsDockedLeft } from '@/app-shell/workspace-docking'
import type { HostedAppRailTools } from '@/app-shell/WorkspaceRailDndContext'
import { activityBarDockId } from '@/components/right-sidebar/activity-bar/activity-bar-docking'
import {
  activityOrderForPage,
  mergeActivityOrder,
  reorderActivityOrders
} from '@/components/right-sidebar/activity-bar/activity-bar-arrangement'
import {
  appRailToolOrderKey,
  extractOrderedRailToolIds,
  isAppRailToolOrderKey,
  parseAppRailDragId,
  placeAppRailOrder,
  reorderAppRailOrder
} from './app-rail-order'

function syncHostedToolsActivityOrder(
  hostedTools: HostedAppRailTools,
  nextUnifiedOrder: readonly string[],
  toolIds: readonly string[]
): void {
  const state = useAppStore.getState()
  const orderedRailToolIds = extractOrderedRailToolIds(
    nextUnifiedOrder,
    toolIds,
    hostedTools.isBotSurface
  )
  const currentToolOrder = activityOrderForPage(
    { order: state.activityBarOrder, botOrder: state.activityBarBotOrder },
    hostedTools.isBotPage
  )
  const merged = mergeActivityOrder(currentToolOrder, orderedRailToolIds)
  const next = reorderActivityOrders(
    { order: state.activityBarOrder, botOrder: state.activityBarBotOrder },
    hostedTools.isBotPage,
    merged
  )
  if (hostedTools.isBotPage) {
    state.setActivityBarBotOrder(next.botOrder)
  } else {
    state.setActivityBarOrder(next.order)
  }
}

function resolveOrderKeyInRail(
  dragId: string | number,
  hostedTools: HostedAppRailTools | null
): string | null {
  const entry = parseAppRailDragId(dragId)
  if (entry) {
    return entry
  }
  if (hostedTools?.items.some((item) => item.id === dragId)) {
    return appRailToolOrderKey(String(dragId), hostedTools.isBotSurface)
  }
  return null
}

export function moveAppRailItemStep(
  visibleOrderKeys: readonly string[],
  hostedTools: HostedAppRailTools | null,
  orderKey: string,
  offset: -1 | 1
): void {
  const index = visibleOrderKeys.indexOf(orderKey)
  const neighbour = visibleOrderKeys[index + offset]
  if (index === -1 || !neighbour) {
    return
  }
  const state = useAppStore.getState()
  const nextOrder = reorderAppRailOrder(visibleOrderKeys, state.appRailOrder, orderKey, neighbour)
  if (!nextOrder) {
    return
  }
  state.setAppRailOrder(nextOrder)
  if (hostedTools && isAppRailToolOrderKey(orderKey)) {
    syncHostedToolsActivityOrder(
      hostedTools,
      nextOrder,
      hostedTools.items.map((item) => item.id)
    )
  }
}

export function resetAppRailToolOrder(): void {
  const state = useAppStore.getState()
  state.setActivityBarOrder([])
  state.setActivityBarBotOrder([])
  state.setActivityBarHidden([])
  if (state.appRailOrder.some(isAppRailToolOrderKey)) {
    state.setAppRailOrder(state.appRailOrder.filter((key) => !isAppRailToolOrderKey(key)))
  }
}

export function finishAppRailDrag(
  event: DragEndEvent,
  visibleOrderKeys: readonly string[],
  hostedTools: HostedAppRailTools | null
): boolean {
  const { active, over } = event
  const state = useAppStore.getState()
  const activeEntry = parseAppRailDragId(active.id)
  if (activeEntry) {
    if (!over || active.id === over.id) {
      return true
    }
    const overOrderKey = resolveOrderKeyInRail(over.id, hostedTools)
    const overOwnDock = Boolean(hostedTools && over.id === activityBarDockId(hostedTools.side))
    if (!overOrderKey && !overOwnDock) {
      return active.id !== APP_RAIL_BOTS_DOCK_ID
    }
    if (active.id === APP_RAIL_BOTS_DOCK_ID && selectBotsDockedLeft(state)) {
      state.setAppRailBotsSide('right')
      state.setAppRailOrder(
        placeAppRailOrder(visibleOrderKeys, state.appRailOrder, 'bots', overOrderKey ?? undefined)
      )
      return true
    }
    const targetKey = overOrderKey ?? visibleOrderKeys.at(-1)
    const nextOrder = targetKey
      ? reorderAppRailOrder(visibleOrderKeys, state.appRailOrder, activeEntry, targetKey)
      : null
    if (nextOrder) {
      state.setAppRailOrder(nextOrder)
    }
    return true
  }

  if (!hostedTools) {
    return false
  }
  const activeTool = hostedTools.allItems.find((item) => item.id === active.id)
  if (!activeTool) {
    return false
  }
  if (!over || active.id === over.id) {
    return active.id === over?.id
  }
  const overOrderKey = resolveOrderKeyInRail(over.id, hostedTools)
  const overOwnDock = over.id === activityBarDockId(hostedTools.side)
  if (!overOrderKey && !overOwnDock) {
    return false
  }

  const activeOrderKey = appRailToolOrderKey(activeTool.id, hostedTools.isBotSurface)
  const isAlreadyInRail = hostedTools.items.some((item) => item.id === activeTool.id)
  if (isAlreadyInRail) {
    const targetKey = overOrderKey ?? visibleOrderKeys.at(-1)
    const nextOrder = targetKey
      ? reorderAppRailOrder(visibleOrderKeys, state.appRailOrder, activeOrderKey, targetKey)
      : null
    if (nextOrder) {
      state.setAppRailOrder(nextOrder)
      syncHostedToolsActivityOrder(
        hostedTools,
        nextOrder,
        hostedTools.items.map((item) => item.id)
      )
    }
    return true
  }

  hostedTools.onMoveItem(activeTool.id, hostedTools.side)
  const nextOrder = placeAppRailOrder(
    visibleOrderKeys,
    state.appRailOrder,
    activeOrderKey,
    overOrderKey ?? undefined
  )
  state.setAppRailOrder(nextOrder)
  syncHostedToolsActivityOrder(hostedTools, nextOrder, [
    ...hostedTools.items.map((item) => item.id),
    activeTool.id
  ])
  return true
}
