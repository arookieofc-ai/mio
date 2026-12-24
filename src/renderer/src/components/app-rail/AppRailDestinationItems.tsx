import { activityItemStatus } from '@/components/right-sidebar/activity-bar/activity-bar-item-names'
import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { DragOverlay, useDndContext, useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import { cn } from '@/lib/class-names'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import type { HostedAppRailTools } from '@/app-shell/WorkspaceRailDndContext'
import type { ActivityBarItem } from '@/components/right-sidebar/activity-bar/activity-bar-buttons'
import { activityBarDockId } from '@/components/right-sidebar/activity-bar/activity-bar-docking'
import { SortableActivityButton } from '@/components/right-sidebar/activity-bar/sortable-activity-button'
import { ActivityBarPositionMenuHost } from '@/components/right-sidebar/activity-bar/lazy-activity-bar-position-menu'
import { AppRailBotsItem } from './AppRailBotsItem'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  AppRailButton,
  RailItem
} from './AppRailButton'
import { renderRailEntryIcon, type RailEntry } from './app-rail-entry-icons'
import { appRailToolFocusId } from './app-rail-keyboard'
import { WORKSPACE_LIST_REGION_ID } from './app-rail-layout'
import {
  appRailDragId,
  isAppRailOrderOnlyDragId,
  parseAppRailDragId,
  type AppRailOrderableId,
  type UnifiedAppRailItem
} from './app-rail-order'

export function AppRailToolsDropOverlay({
  side,
  empty
}: {
  side: ActivityBarSide
  empty: boolean
}): React.JSX.Element {
  const dockId = activityBarDockId(side)
  const { setNodeRef } = useDroppable({ id: dockId, data: { inAppRail: true, isDock: true } })
  const { active, over } = useDndContext()
  const externalDockDragActive =
    active !== null &&
    active.data.current?.inAppRail !== true &&
    !isAppRailOrderOnlyDragId(active.id)
  const isOver =
    externalDockDragActive && (over?.id === dockId || over?.data.current?.inAppRail === true)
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
  listShowsWorkspaces: boolean
  listShowsChat: boolean
  listShowsBots: boolean
  workbenchActive: boolean
  listVisible: boolean
  listRegionPresent: boolean
  tabStopItem: string | null
  canDockBotsLeft: boolean
  hasCustomToolOrder: boolean
  activateEntry: (id: RailEntry) => void
  onMoveBotsLeft: () => void
  onMoveItemStep: (orderKey: string, offset: -1 | 1) => void
  onResetToolOrder: () => void
}

function SortableAppRailEntry({
  id,
  label,
  active,
  ownsList,
  listVisible,
  listRegionPresent,
  tabStop,
  onActivate
}: {
  id: Exclude<RailEntry, 'bots'>
  label: string
  active: boolean
  ownsList: boolean
  listVisible: boolean
  listRegionPresent: boolean
  tabStop: boolean
  onActivate: () => void
}): React.JSX.Element {
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id: appRailDragId(id), data: { inAppRail: true } })
  const { active: dndActive, over } = useDndContext()
  const isExternalDropTarget =
    dndActive !== null &&
    dndActive.data.current?.inAppRail !== true &&
    over?.id === appRailDragId(id)
  return (
    <RailItem tooltip={label} disabled={isDragging}>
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
    </RailItem>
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
  listShowsWorkspaces,
  listShowsChat,
  listShowsBots,
  workbenchActive,
  listVisible,
  listRegionPresent,
  tabStopItem,
  canDockBotsLeft,
  hasCustomToolOrder,
  activateEntry,
  onMoveBotsLeft,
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
        const ownsList =
          (id === 'workspaces' && listShowsWorkspaces) ||
          (id === 'chat' && listShowsChat && !workbenchActive) ||
          (id === 'bots' && listShowsBots && !workbenchActive) ||
          (id === 'workbench' && workbenchActive)
        if (id === 'bots') {
          return (
            <AppRailBotsItem
              key={id}
              label={destinationLabel(id)}
              active={destinationActive(id)}
              ownsList={ownsList}
              listVisible={listVisible}
              listRegionPresent={listRegionPresent}
              tabStop={tabStopItem === id}
              canMoveLeft={canDockBotsLeft}
              onActivate={() => activateEntry(id)}
              onMoveLeft={onMoveBotsLeft}
            />
          )
        }
        return (
          <SortableAppRailEntry
            key={id}
            id={id}
            label={destinationLabel(id)}
            active={destinationActive(id)}
            ownsList={ownsList}
            listVisible={listVisible}
            listRegionPresent={listRegionPresent}
            tabStop={tabStopItem === id}
            onActivate={() => activateEntry(id)}
          />
        )
      })}
    </SortableContext>
  )
}

export function AppRailDragOverlay({
  labelFor
}: {
  labelFor: (id: AppRailOrderableId) => string
}): React.ReactPortal {
  const { active } = useDndContext()
  const entryId = parseAppRailDragId(active?.id)
  return createPortal(
    <DragOverlay dropAnimation={null}>
      {entryId ? (
        <div className="pointer-events-none flex items-center gap-2 rounded-md border border-border bg-popover px-2 py-1.5 text-xs text-popover-foreground shadow-floating">
          {renderRailEntryIcon(entryId, APP_RAIL_ICON_SIZE, APP_RAIL_ICON_STROKE_WIDTH)}
          {labelFor(entryId)}
        </div>
      ) : null}
    </DragOverlay>,
    document.body
  )
}
