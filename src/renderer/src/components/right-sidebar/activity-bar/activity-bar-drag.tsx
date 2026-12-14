import { createPortal } from 'react-dom'
import { Bot } from 'lucide-react'
import {
  DragOverlay,
  pointerWithin,
  useDndContext,
  type CollisionDetection,
  type DragEndEvent
} from '@dnd-kit/core'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { APP_RAIL_BOTS_DOCK_ID } from '@/app-shell/workspace-docking'
import type { ActivityBarSide } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { activityBarDockId, activityBarSideFor, placeActivityInDock } from './activity-bar-docking'
import { moveStripActivity, reorderActivityOrders } from './activity-bar-arrangement'
import type { ActivityBarItem } from './activity-bar-buttons'

export const dockCollisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const dock = ({ id }: { id: string | number }): boolean =>
    id === activityBarDockId('left') || id === activityBarDockId('right')
  return hits.filter((hit) => !dock(hit)).concat(hits.filter(dock))
}

export function finishActivityBarDrag(
  { active, over }: DragEndEvent,
  visibleItems: ActivityBarItem[],
  topStripIds: ReadonlySet<string> | null,
  defaultSide: ActivityBarSide,
  isBotPage: boolean,
  isBotSurface = isBotPage
): void {
  if (!over || active.id === over.id) {
    return
  }
  const state = useAppStore.getState()
  const sideById = state.activityBarSideById
  const sideOf = (id: string): ActivityBarSide =>
    activityBarSideFor(id, sideById, defaultSide, isBotSurface)
  const resolveDestination = (): ActivityBarSide | null => {
    const overItem = visibleItems.find((entry) => entry.id === over.id)
    if (overItem) {
      return sideOf(overItem.id)
    }
    if (over.id === activityBarDockId('left')) {
      return 'left'
    }
    if (over.id === activityBarDockId('right')) {
      return 'right'
    }
    return null
  }

  if (active.id === APP_RAIL_BOTS_DOCK_ID) {
    if (topStripIds) {
      return
    }
    const destination = resolveDestination()
    if (destination) {
      state.setAppRailBotsSide(destination)
    }
    return
  }

  const item = visibleItems.find((entry) => entry.id === active.id)
  if (!item) {
    return
  }
  const ids = visibleItems.map((entry) => entry.id)
  let next: string[] | null
  if (topStripIds) {
    next = moveStripActivity(ids, topStripIds, item.id, String(over.id))
  } else {
    const overItem = visibleItems.find((entry) => entry.id === over.id)
    const destination = resolveDestination()
    if (!destination) {
      return
    }
    const origin = sideOf(item.id)
    next =
      origin === destination && overItem
        ? moveStripActivity(
            ids,
            new Set(ids.filter((id) => sideOf(id) === origin)),
            item.id,
            overItem.id
          )
        : placeActivityInDock(
            ids,
            item.id,
            overItem?.id,
            destination,
            sideById,
            defaultSide,
            isBotSurface
          )
    if (origin !== destination) {
      state.setActivityBarSide(item.id, destination, { isBotSurface })
    }
  }
  if (!next) {
    return
  }
  const order = reorderActivityOrders(
    { order: state.activityBarOrder, botOrder: state.activityBarBotOrder },
    isBotPage,
    next
  )
  if (isBotPage) {
    state.setActivityBarBotOrder(order.botOrder)
  } else {
    state.setActivityBarOrder(order.order)
  }
}

export function SideActivityDragOverlay({
  items
}: {
  items: ActivityBarItem[]
}): React.ReactPortal {
  const t = useTranslate()
  const { active } = useDndContext()
  const isBots = active?.id === APP_RAIL_BOTS_DOCK_ID
  const item = isBots ? null : items.find((candidate) => candidate.id === active?.id)
  const Icon = isBots ? Bot : item?.icon
  const title = isBots ? t('bots.section.title', 'Bots') : item?.title
  return createPortal(
    <DragOverlay dropAnimation={null}>
      {Icon && title ? (
        <div className="pointer-events-none flex items-center gap-2 rounded-md border border-border bg-popover px-2 py-1.5 text-xs text-popover-foreground shadow-floating">
          <Icon size={16} />
          {title}
        </div>
      ) : null}
    </DragOverlay>,
    document.body
  )
}
