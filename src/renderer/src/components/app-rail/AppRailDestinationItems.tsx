import React from 'react'
import { createPortal } from 'react-dom'
import { DragOverlay, useDndContext } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { cn } from '@/lib/class-names'
import { AppRailBotsItem } from './AppRailBotsItem'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  AppRailButton,
  RailItem
} from './AppRailButton'
import { renderRailEntryIcon, type RailEntry } from './app-rail-entry-icons'
import { WORKSPACE_LIST_REGION_ID } from './app-rail-layout'
import { appRailDragId, parseAppRailDragId, type AppRailOrderableId } from './app-rail-order'

type AppRailDestinationItemsProps = {
  entries: RailEntry[]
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
  activateEntry: (id: RailEntry) => void
  onMoveBotsLeft: () => void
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
    useSortable({ id: appRailDragId(id) })
  const { active: dndActive, over } = useDndContext()
  const isExternalDropTarget =
    dndActive !== null &&
    parseAppRailDragId(dndActive.id) === null &&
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

export function AppRailDestinationItems({
  entries,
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
  activateEntry,
  onMoveBotsLeft
}: AppRailDestinationItemsProps): React.JSX.Element {
  return (
    <SortableContext items={entries.map(appRailDragId)} strategy={verticalListSortingStrategy}>
      {entries.map((id) => {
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
