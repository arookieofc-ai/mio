import type { DragEndEvent } from '@dnd-kit/core'
import { useAppStore } from '@/store/index'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import type { HostedAppRailTools } from '@/app-shell/WorkspaceRailDndContext'
import {
  activityOrderForPage,
  mergeActivityOrder,
  reorderActivityOrders
} from '@/components/right-sidebar/activity-bar/activity-bar-arrangement'
import {
  appRailDragId,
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
  { active, over }: DragEndEvent,
  side: ActivityBarSide,
  orderKeys: readonly string[],
  hostedTools: HostedAppRailTools | null
): void {
  if (!over || active.id === over.id) {
    return
  }
  const state = useAppStore.getState()
  if (active.id === appRailDragId('account') || active.id === appRailDragId('customize')) {
    state.setAppRailItemSide(String(active.id), side)
    return
  }

  const entry = parseAppRailDragId(active.id)
  const tool = hostedTools?.allItems.find((item) => item.id === active.id)
  if (!entry && !tool) {
    return
  }
  const key = entry ?? appRailToolOrderKey(String(active.id), hostedTools?.isBotSurface)
  const target = resolveOrderKeyInRail(over.id, hostedTools)
  const movingAcross = active.data.current?.appRailSide !== side
  const next = movingAcross
    ? placeAppRailOrder(orderKeys, state.appRailOrder, key, target ?? undefined)
    : reorderAppRailOrder(orderKeys, state.appRailOrder, key, target ?? orderKeys.at(-1) ?? key)
  if (!next) {
    return
  }
  if (movingAcross) {
    if (entry) {
      state.setAppRailItemSide(appRailDragId(entry), side)
    } else if (tool) {
      hostedTools?.onMoveItem(tool.id, side)
    }
  }
  state.setAppRailOrder(next)
  if (tool && hostedTools) {
    const ids = hostedTools.items.map((item) => item.id)
    if (movingAcross) {
      ids.push(tool.id)
    }
    syncHostedToolsActivityOrder(hostedTools, next, ids)
  }
}
