import { activityItemStatus } from '@/components/right-sidebar/activity-bar/activity-bar-item-names'
import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { DragOverlay, useDndContext, useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem
} from '@/components/ui/context-menu'
import type { HostedAppRailTools } from '@/app-shell/WorkspaceRailDndContext'
import {
  openKeyboardContextMenu,
  type ActivityBarItem
} from '@/components/right-sidebar/activity-bar/activity-bar-buttons'
import { activityBarDockId } from '@/components/right-sidebar/activity-bar/activity-bar-docking'
import { SortableActivityButton } from '@/components/right-sidebar/activity-bar/sortable-activity-button'
import { ActivityBarPositionMenuHost } from '@/components/right-sidebar/activity-bar/lazy-activity-bar-position-menu'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  AppRailButton,
  RailItem
} from './AppRailButton'
import { renderRailEntryIcon, type RailEntry } from './app-rail-entry-icons'
import { appRailToolFocusId } from './app-rail-keyboard'
import { appRailDragId, parseAppRailDragId, type UnifiedAppRailItem } from './app-rail-order'

export function AppRailToolsDropOverlay({
  side,
  empty
}: {
  side: ActivityBarSide
  empty: boolean
}): React.JSX.Element {
  const dockId = activityBarDockId(side)
  const { setNodeRef } = useDroppable({ id: dockId, data: { appRailSide: side, isDock: true } })
  const { active, over } = useDndContext()
  const origin = active?.data.current?.appRailSide
  const externalDockDragActive = origin && origin !== side
  const isOver = over?.data.current?.appRailSide === side
  return (
    <div
      ref={setNodeRef}
      data-activity-bar-dock={side}
      className={cn(
        'pointer-events-none absolute inset-0 z-20 transition-colors',
        externalDockDragActive &&
          (isOver ? 'bg-accent/25 ring-1 ring-inset ring-ring' : empty && 'bg-accent/15')
      )}
    />
  )
}

type AppRailDestinationItemsProps = {
  items: readonly UnifiedAppRailItem<RailEntry, ActivityBarItem>[]
  hostedTools: HostedAppRailTools | null
  destinationLabel: (id: RailEntry) => string
  destinationActive: (id: RailEntry) => boolean
  side: ActivityBarSide
  entryControls: (id: RailEntry) => { expanded?: boolean; controls?: string }
  tabStopItem: string | null
  hasCustomToolOrder: boolean
  activateEntry: (id: RailEntry) => void
  onMoveItemStep: (orderKey: string, offset: -1 | 1) => void
  onResetToolOrder: () => void
}

function SortableAppRailEntry({
  id,
  side,
  label,
  active,
  controls,
  expanded,
  tabStop,
  onActivate
}: {
  id: RailEntry
  side: ActivityBarSide
  label: string
  active: boolean
  controls?: string
  expanded?: boolean
  tabStop: boolean
  onActivate: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [menuOpen, setMenuOpen] = useState(false)
  const dragId = appRailDragId(id)
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id: dragId, data: { appRailSide: side } })
  const { active: dndActive, over } = useDndContext()
  const isExternalDropTarget = dndActive?.data.current?.appRailSide !== side && over?.id === dragId
  return (
    <ContextMenu onOpenChange={setMenuOpen}>
      <RailItem tooltip={label} disabled={isDragging || menuOpen}>
        <ContextMenuTrigger asChild>
          <AppRailButton
            ref={(node) => {
              setNodeRef(node)
              setActivatorNodeRef(node)
            }}
            {...listeners}
            itemId={id}
            icon={renderRailEntryIcon(id, APP_RAIL_ICON_SIZE, APP_RAIL_ICON_STROKE_WIDTH)}
            label={label}
            active={active}
            aria-expanded={expanded}
            aria-controls={controls}
            tabStop={tabStop}
            className={cn(isDragging && 'opacity-40', isExternalDropTarget && 'ring-2 ring-ring')}
            style={{
              transform: transform
                ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
                : undefined,
              transition
            }}
            onClick={onActivate}
            onKeyDown={openKeyboardContextMenu}
          />
        </ContextMenuTrigger>
      </RailItem>
      <ContextMenuContent data-activity-bar-menu="">
        <ContextMenuItem
          onSelect={() =>
            useAppStore.getState().setAppRailItemSide(dragId, side === 'left' ? 'right' : 'left')
          }
        >
          {side === 'left'
            ? t('activityBar.moveToRight', 'Move to right')
            : t('activityBar.moveToLeft', 'Move to left')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function HostedRailToolItem({
  tool,
  hostedTools,
  tabStop,
  canMoveUp,
  canMoveDown,
  hasCustomToolOrder,
  onMoveStep,
  onResetToolOrder
}: {
  tool: ActivityBarItem
  hostedTools: HostedAppRailTools
  tabStop: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  hasCustomToolOrder: boolean
  onMoveStep: (offset: -1 | 1) => void
  onResetToolOrder: () => void
}): React.JSX.Element {
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <ContextMenu onOpenChange={setMenuOpen}>
      <ContextMenuTrigger asChild>
        <div className="flex shrink-0 items-center justify-center">
          <SortableActivityButton
            item={tool}
            layout="side"
            side={hostedTools.side}
            inAppRail
            active={hostedTools.effectiveTab === tool.id}
            onClick={(fromKeyboard) => hostedTools.onSelect(tool.id, fromKeyboard)}
            statusIndicator={activityItemStatus(tool, hostedTools.checksStatus)}
            tabIndex={tabStop ? 0 : -1}
          />
        </div>
      </ContextMenuTrigger>
      <ActivityBarPositionMenuHost
        open={menuOpen}
        currentPosition="side"
        onChangePosition={(position) => position === 'top' && hostedTools.onUseTop()}
        pluginKey={tool.pluginKey ?? null}
        itemId={tool.id}
        items={hostedTools.allItems}
        isBotPage={hostedTools.isBotPage}
        dockSide={hostedTools.side}
        onMoveItem={hostedTools.onMoveItem}
        canMoveUp={canMoveUp}
        canMoveDown={canMoveDown}
        onMoveStep={onMoveStep}
        onResetOrder={onResetToolOrder}
        hasCustomOrder={hasCustomToolOrder}
      />
    </ContextMenu>
  )
}

export function AppRailDestinationItems({
  items,
  hostedTools,
  destinationLabel,
  destinationActive,
  side,
  entryControls,
  tabStopItem,
  hasCustomToolOrder,
  activateEntry,
  onMoveItemStep,
  onResetToolOrder
}: AppRailDestinationItemsProps): React.JSX.Element {
  return (
    <SortableContext
      items={items.map((item) => item.dragId)}
      strategy={verticalListSortingStrategy}
    >
      {items.map((item, index) => {
        if (item.kind === 'tool') {
          if (!hostedTools) {
            return null
          }
          return (
            <HostedRailToolItem
              key={item.orderKey}
              tool={item.tool}
              hostedTools={hostedTools}
              tabStop={tabStopItem === appRailToolFocusId(item.tool.id)}
              canMoveUp={index > 0}
              canMoveDown={index < items.length - 1}
              hasCustomToolOrder={hasCustomToolOrder}
              onMoveStep={(offset) => onMoveItemStep(item.orderKey, offset)}
              onResetToolOrder={onResetToolOrder}
            />
          )
        }
        const id = item.id
        return (
          <SortableAppRailEntry
            key={id}
            id={id}
            label={destinationLabel(id)}
            active={destinationActive(id)}
            side={side}
            {...entryControls(id)}
            tabStop={tabStopItem === id}
            onActivate={() => activateEntry(id)}
          />
        )
      })}
    </SortableContext>
  )
}

export function AppRailDragOverlay(): React.ReactPortal {
  const { active } = useDndContext()
  const entryId = parseAppRailDragId(active?.id)
  const menu = active?.data.current
  return createPortal(
    <DragOverlay dropAnimation={null}>
      {entryId || menu?.icon ? (
        <div
          aria-hidden
          className="pointer-events-none flex size-full items-center justify-center rounded-md border border-border bg-popover text-popover-foreground shadow-floating"
        >
          {entryId
            ? renderRailEntryIcon(entryId, APP_RAIL_ICON_SIZE, APP_RAIL_ICON_STROKE_WIDTH)
            : menu?.icon}
        </div>
      ) : null}
    </DragOverlay>,
    document.body
  )
}
