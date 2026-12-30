import { useMemo, useState } from 'react'
import { useDroppable, useDndContext } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type {
  ActivityBarSide,
  ActiveRightSidebarTab
} from '../../../../../shared/ui-chrome/ui-chrome-types'
import type { CheckStatus } from '../../../../../shared/github/pull-requests/pull-request-types'
import { cn } from '@/lib/class-names'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useRegisterAppRailHostedTools } from '@/app-shell/WorkspaceRailDndContext'
import { TopActivityOverflowMenu, type ActivityBarItem } from './activity-bar-buttons'
import { activityItemStatus } from './activity-bar-item-names'
import { SortableActivityButton } from './sortable-activity-button'
import { ActivityBarPositionMenuHost } from './lazy-activity-bar-position-menu'
import { useActivityBarContextPlugin } from './use-activity-bar-context-plugin'
import { activityBarDockId } from './activity-bar-docking'

type RightSidebarSideActivityBarProps = {
  side: ActivityBarSide
  items: ActivityBarItem[]
  allItems: ActivityBarItem[]
  effectiveTab: ActiveRightSidebarTab | null
  hiddenActiveItem?: ActivityBarItem
  isBotPage: boolean
  isBotSurface?: boolean
  checksStatus: CheckStatus | 'cancelled' | null
  inAppRail?: boolean
  panelToolsRef?: React.Ref<HTMLDivElement>
  onSelect: (tab: ActiveRightSidebarTab, fromKeyboard: boolean) => void
  onUseTop: () => void
  onMoveItem: (tab: ActiveRightSidebarTab, side: ActivityBarSide) => void
}

function HostedAppRailToolsBridge({
  side,
  items,
  allItems,
  effectiveTab,
  hiddenActiveItem,
  isBotPage,
  isBotSurface = isBotPage,
  checksStatus,
  onSelect,
  onUseTop,
  onMoveItem
}: RightSidebarSideActivityBarProps): null {
  useRegisterAppRailHostedTools({
    side,
    items,
    allItems,
    effectiveTab,
    hiddenActiveItem,
    isBotPage,
    isBotSurface,
    checksStatus,
    onSelect,
    onUseTop,
    onMoveItem
  })
  return null
}

function StandaloneSideActivityBar({
  side,
  items,
  allItems,
  effectiveTab,
  hiddenActiveItem,
  isBotPage,
  checksStatus,
  panelToolsRef,
  onSelect,
  onUseTop,
  onMoveItem
}: RightSidebarSideActivityBarProps): React.JSX.Element | null {
  const t = useTranslate()
  const { active, over } = useDndContext()
  const contextPlugin = useActivityBarContextPlugin()
  const [menuOpen, setMenuOpen] = useState(false)
  const dockId = activityBarDockId(side)
  const { setNodeRef } = useDroppable({ id: dockId })
  const itemIds = useMemo(() => new Set(items.map((item) => item.id)), [items])
  const dockDragActive = active !== null
  const empty = items.length === 0 && !hiddenActiveItem && !panelToolsRef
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
            active={effectiveTab === item.id}
            onClick={(fromKeyboard) => onSelect(item.id, fromKeyboard)}
            statusIndicator={activityItemStatus(item, checksStatus)}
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
        />
      )}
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
    />
  )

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

export function RightSidebarSideActivityBar(
  props: RightSidebarSideActivityBarProps
): React.JSX.Element | null {
  if (props.inAppRail) {
    return <HostedAppRailToolsBridge {...props} />
  }
  return <StandaloneSideActivityBar {...props} />
}
