import { useEffect, useMemo, useState } from 'react'
import { useDroppable, useDraggable, useDndContext } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Bot } from 'lucide-react'
import type {
  ActivityBarSide,
  ActiveRightSidebarTab
} from '../../../../../shared/ui-chrome/ui-chrome-types'
import type { CheckStatus } from '../../../../../shared/github/pull-requests/pull-request-types'
import { cn } from '@/lib/class-names'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { APP_RAIL_BOTS_DOCK_ID, selectBotsDockedLeft } from '@/app-shell/workspace-docking'
import { isAppRailOrderOnlyDragId } from '@/components/app-rail/app-rail-order'
import {
  selectBotsRailPanel,
  selectWorkspaceListOpen,
  WORKSPACE_LIST_REGION_ID
} from '@/components/app-rail/app-rail-layout'
import { activateBotsRailItem, navigateFromRail } from '@/components/app-rail/app-rail-navigation'
import { useAppStore } from '@/store'
import { useWorkspaceListRegionPresent } from '@/components/app-rail/workspace-list-region-presence'
import { RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME } from '../layout/right-sidebar-titlebar-drag-regions'
import {
  openKeyboardContextMenu,
  TopActivityOverflowMenu,
  type ActivityBarItem
} from './activity-bar-buttons'
import { SortableActivityButton } from './sortable-activity-button'
import { ActivityBarPositionMenuHost } from './lazy-activity-bar-position-menu'
import { useActivityBarContextPlugin } from './use-activity-bar-context-plugin'
import { activityBarDockId } from './activity-bar-docking'

export type DockedBotsRailEntry = {
  active: boolean
  listVisible: boolean
  onActivate: () => void
  onMoveSide: (side: ActivityBarSide) => void
}

export function useDockedLeftBotsRailEntry(vertical: boolean): DockedBotsRailEntry | undefined {
  const botsDockedLeft = useAppStore(selectBotsDockedLeft)
  const botsActive = useAppStore((s) => s.activeView === 'terminal' && selectBotsRailPanel(s))
  const listVisible = useAppStore(selectWorkspaceListOpen)
  const setAppRailBotsSide = useAppStore((s) => s.setAppRailBotsSide)
  if (!vertical || !botsDockedLeft) {
    return undefined
  }
  return {
    active: botsActive,
    listVisible,
    onActivate: () => navigateFromRail(() => activateBotsRailItem(useAppStore)),
    onMoveSide: setAppRailBotsSide
  }
}

function DockedBotsRailButton({
  active,
  listVisible,
  onActivate
}: {
  active: boolean
  listVisible: boolean
  onActivate: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('bots.section.title', 'Bots')
  const listRegionPresent = useWorkspaceListRegionPresent()
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const { setNodeRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({
    id: APP_RAIL_BOTS_DOCK_ID
  })

  useEffect(() => {
    if (!tooltipOpen) {
      return
    }
    const close = (): void => setTooltipOpen(false)
    document.addEventListener('contextmenu', close)
    return () => document.removeEventListener('contextmenu', close)
  }, [tooltipOpen])

  return (
    <Tooltip open={tooltipOpen} onOpenChange={setTooltipOpen}>
      <TooltipTrigger asChild>
        <button
          ref={(node) => {
            setNodeRef(node)
            setActivatorNodeRef(node)
          }}
          {...listeners}
          type="button"
          onKeyDown={openKeyboardContextMenu}
          onClick={onActivate}
          {...keepPaneFocusPressProps}
          data-workspace-board-dismiss=""
          data-activity-item-id={APP_RAIL_BOTS_DOCK_ID}
          data-app-rail-item="bots"
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          aria-expanded={active ? listVisible : undefined}
          aria-controls={active && listRegionPresent ? WORKSPACE_LIST_REGION_ID : undefined}
          className={cn(
            'relative flex h-10 w-10 shrink-0 items-center justify-center transition-colors [&>svg]:transition-opacity',
            RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME,
            active
              ? 'text-foreground'
              : 'text-muted-foreground [&>svg]:opacity-60 hover:[&>svg]:opacity-100 forced-colors:[&>svg]:opacity-100',
            isDragging && 'opacity-40'
          )}
        >
          <Bot size={18} aria-hidden />
          {active ? (
            <div className="absolute top-[25%] bottom-[25%] left-0 w-[2px] rounded-r bg-activity-bar-indicator" />
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function RightSidebarSideActivityBar({
  side,
  items,
  allItems,
  effectiveTab,
  hiddenActiveItem,
  isBotPage,
  checksStatus,
  inAppRail = false,
  panelToolsRef,
  dockedBots,
  onSelect,
  onUseTop,
  onMoveItem
}: {
  side: ActivityBarSide
  items: ActivityBarItem[]
  allItems: ActivityBarItem[]
  effectiveTab: ActiveRightSidebarTab | null
  hiddenActiveItem?: ActivityBarItem
  isBotPage: boolean
  checksStatus: CheckStatus | 'cancelled' | null
  inAppRail?: boolean
  panelToolsRef?: React.Ref<HTMLDivElement>
  dockedBots?: DockedBotsRailEntry
  onSelect: (tab: ActiveRightSidebarTab, fromKeyboard: boolean) => void
  onUseTop: () => void
  onMoveItem: (tab: ActiveRightSidebarTab, side: ActivityBarSide) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const { active, over } = useDndContext()
  const contextPlugin = useActivityBarContextPlugin()
  const [menuOpen, setMenuOpen] = useState(false)
  const dockId = activityBarDockId(side)
  const { setNodeRef } = useDroppable({ id: dockId })
  const itemIds = useMemo(() => new Set(items.map((item) => item.id)), [items])
  const dockDragActive = active !== null && !isAppRailOrderOnlyDragId(active.id)
  const hasToolItems = items.length > 0 || Boolean(hiddenActiveItem)
  const empty = !hasToolItems && !dockedBots && !panelToolsRef
  if (empty && !dockDragActive) {
    return null
  }
  const isOver =
    dockDragActive && (over?.id === dockId || items.some((item) => item.id === over?.id))
  const dockAriaLabel =
    side === 'left'
      ? t('activityBar.leftTools', 'Tools on the left')
      : t('activityBar.rightTools', 'Tools on the right')

  const buttons = (
    <TooltipProvider>
      <SortableContext items={Array.from(itemIds)} strategy={verticalListSortingStrategy}>
        {items.map((item) => (
          <SortableActivityButton
            key={item.id}
            item={item}
            layout="side"
            side={side}
            inAppRail={inAppRail}
            active={effectiveTab === item.id}
            onClick={(fromKeyboard) => onSelect(item.id, fromKeyboard)}
            statusIndicator={item.id === 'checks' ? checksStatus : null}
          />
        ))}
      </SortableContext>
      {hiddenActiveItem && effectiveTab && (
        <TopActivityOverflowMenu
          items={[hiddenActiveItem]}
          activeTab={effectiveTab}
          onSelect={onSelect}
          checksStatus={checksStatus}
          arrangementItems={allItems}
          activityBarPosition="side"
          onChangeActivityBarPosition={(position) => position === 'top' && onUseTop()}
          isBotPage={isBotPage}
          inAppRail={inAppRail}
        />
      )}
      {dockedBots ? (
        <>
          {hasToolItems ? (
            <div aria-hidden className="my-1.5 w-5 shrink-0 border-t border-border" />
          ) : null}
          <DockedBotsRailButton
            active={dockedBots.active}
            listVisible={dockedBots.listVisible}
            onActivate={dockedBots.onActivate}
          />
        </>
      ) : null}
    </TooltipProvider>
  )

  const positionMenu = (
    <ActivityBarPositionMenuHost
      open={menuOpen}
      currentPosition="side"
      onChangePosition={(position) => position === 'top' && onUseTop()}
      pluginKey={contextPlugin.pluginKey}
      itemId={contextPlugin.itemId}
      items={allItems}
      stripItemIds={itemIds}
      isBotPage={isBotPage}
      dockSide={side}
      onMoveItem={onMoveItem}
      onMoveBots={dockedBots?.onMoveSide}
    />
  )

  if (inAppRail) {
    return (
      <>
        <div
          ref={setNodeRef}
          data-activity-bar-dock={side}
          className={cn(
            'pointer-events-none absolute inset-0 z-20 transition-colors',
            dockDragActive &&
              (isOver ? 'bg-accent/25 ring-1 ring-inset ring-ring' : empty && 'bg-accent/15')
          )}
        />
        {!empty && (
          <>
            <div
              aria-hidden
              className="mt-2.5 mb-1.5 w-5 shrink-0 border-t border-worktree-sidebar-border"
            />
            <ContextMenu onOpenChange={setMenuOpen}>
              <ContextMenuTrigger
                asChild
                onContextMenu={contextPlugin.onContextMenu}
                onPointerDown={contextPlugin.onPointerDown}
              >
                <div
                  data-app-rail-tools-scroller=""
                  role="group"
                  aria-label={dockAriaLabel}
                  className="scrollbar-sleek flex min-h-0 w-full flex-col items-center gap-2.5 overflow-y-auto py-1"
                >
                  {buttons}
                </div>
              </ContextMenuTrigger>
              {positionMenu}
            </ContextMenu>
          </>
        )}
      </>
    )
  }

  return (
    <ContextMenu onOpenChange={setMenuOpen}>
      <ContextMenuTrigger
        asChild
        onContextMenu={contextPlugin.onContextMenu}
        onPointerDown={contextPlugin.onPointerDown}
      >
        <div
          ref={setNodeRef}
          data-activity-bar-dock={side}
          role="group"
          aria-label={dockAriaLabel}
          className={cn(
            'scrollbar-sleek flex w-10 shrink-0 flex-col items-center overflow-y-auto border-border bg-sidebar',
            side === 'left'
              ? 'order-first border-r'
              : 'order-last border-l side-activity-bar-windows-inset',
            empty &&
              (side === 'left'
                ? 'absolute inset-y-0 left-0 z-20'
                : 'absolute inset-y-0 right-0 z-20'),
            dockDragActive &&
              (isOver ? 'bg-accent ring-1 ring-inset ring-ring' : empty && 'bg-accent/50')
          )}
        >
          {buttons}
          {panelToolsRef && (
            <div
              ref={panelToolsRef}
              data-panel-tool-dock=""
              className="mt-auto flex shrink-0 flex-col items-center empty:hidden"
            />
          )}
        </div>
      </ContextMenuTrigger>
      {positionMenu}
    </ContextMenu>
  )
}
