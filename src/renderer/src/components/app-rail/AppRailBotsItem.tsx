import React, { useEffect, useState } from 'react'
import { useDndContext } from '@dnd-kit/core'
import { useSortable } from '@dnd-kit/sortable'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { APP_RAIL_BOTS_DOCK_ID } from '@/app-shell/workspace-docking'
import { AppRailPopupSide } from './app-rail-popup-side'
import { renderRailEntryIcon } from './app-rail-entry-icons'
import { WORKSPACE_LIST_REGION_ID } from './app-rail-layout'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  AppRailButton,
  RailItem
} from './AppRailButton'

export function AppRailBotsItem({
  label,
  active,
  ownsList,
  listVisible,
  listRegionPresent,
  tabStop,
  canMoveLeft,
  onActivate,
  onMoveLeft
}: {
  label: string
  active: boolean
  ownsList: boolean
  listVisible: boolean
  listRegionPresent: boolean
  tabStop: boolean
  canMoveLeft: boolean
  onActivate: () => void
  onMoveLeft: () => void
}): React.JSX.Element {
  const popupSide = React.useContext(AppRailPopupSide)
  const t = useTranslate()
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } =
    useSortable({
      id: APP_RAIL_BOTS_DOCK_ID,
      data: { inAppRail: true }
    })
  const { active: dndActive, over } = useDndContext()
  const isExternalDropTarget =
    dndActive !== null &&
    dndActive.data.current?.inAppRail !== true &&
    over?.id === APP_RAIL_BOTS_DOCK_ID &&
    dndActive.id !== APP_RAIL_BOTS_DOCK_ID

  useEffect(() => {
    if (!tooltipOpen) {
      return
    }
    const close = (): void => setTooltipOpen(false)
    document.addEventListener('contextmenu', close)
    return () => document.removeEventListener('contextmenu', close)
  }, [tooltipOpen])

  const button = (
    <AppRailButton
      ref={(node) => {
        setNodeRef(node)
        setActivatorNodeRef(node)
      }}
      {...listeners}
      itemId="bots"
      icon={renderRailEntryIcon('bots', APP_RAIL_ICON_SIZE, APP_RAIL_ICON_STROKE_WIDTH)}
      label={label}
      active={active}
      aria-expanded={ownsList ? listVisible : undefined}
      aria-controls={ownsList && listRegionPresent ? WORKSPACE_LIST_REGION_ID : undefined}
      tabStop={tabStop}
      className={cn(isDragging && 'opacity-40', isExternalDropTarget && 'ring-2 ring-ring')}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition
      }}
      onClick={onActivate}
    />
  )

  if (!canMoveLeft) {
    return (
      <RailItem tooltip={label} disabled={isDragging}>
        {button}
      </RailItem>
    )
  }

  return (
    <ContextMenu>
      <Tooltip
        open={!isDragging && tooltipOpen}
        onOpenChange={(nextOpen) => setTooltipOpen(!isDragging && nextOpen)}
      >
        <ContextMenuTrigger asChild>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
        </ContextMenuTrigger>
        <TooltipContent side={popupSide} sideOffset={6}>
          <span className="flex items-center gap-1.5">{label}</span>
        </TooltipContent>
      </Tooltip>
      <ContextMenuContent data-activity-bar-menu="">
        <ContextMenuItem onSelect={onMoveLeft}>
          {t('activityBar.moveToLeft', 'Move to left')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
