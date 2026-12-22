import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { useHelpMenuController } from '@/components/sidebar/chrome/help-menu-controller'
import { useSetupGuideProgressSnapshot } from '@/components/setup-guide/setup-guide-progress-snapshot'
import { AppRailPopupSide } from './app-rail-popup-side'
import { renderRailEntryIcon, type RailEntry } from './app-rail-entry-icons'
import { selectBotsEnabled } from '@/lib/bot-feature-policy'
import { shouldShowAgentDashboardButton } from '@/components/sidebar/chrome/SidebarNav'
import { selectBotsDockedLeft } from '@/app-shell/workspace-docking'
import { AppRailDndHost, useAppRailHostedTools } from '@/app-shell/WorkspaceRailDndContext'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { TopActivityOverflowMenu } from '@/components/right-sidebar/activity-bar/activity-bar-buttons'
import {
  activateBotsRailItem,
  activateAgentDashboardRailItem,
  activateChatRailItem,
  activateWorkbenchRailItem,
  activateWorkspacesRailItem,
  isWorkspacesRailItemActive,
  navigateFromRail
} from './app-rail-navigation'
import { selectSidebarSurface } from './sidebar-surface'
import { selectAgentTasksAvailable, selectChatRailPanel } from '@/app-shell/sidebar-chat-dock'
import { AppRailMoreMenu, useAppRailSlotCapacity } from './AppRailMoreMenu'
import { AppRailCustomizeMenu, type AppRailCustomizeRow } from './AppRailCustomizeMenu'
import { AppRailAccountMenu } from './AppRailAccountMenu'
import { partitionUnifiedAppRailItems } from './app-rail-overflow'
import { railItemOwningFocus, useAppRailFocusRecovery } from './app-rail-focus-ownership'
import { useWorkspaceListRegionPresent } from './workspace-list-region-presence'
import {
  APP_RAIL_DESTINATION_IDS,
  activateRailDestination,
  getRailEntryLabel,
  selectCurrentRailDestination,
  selectShownRailDestinationsKey,
  setRailDestinationShown,
  shownRailDestinationsFromKey,
  type AppRailDestinationId
} from './app-rail-destinations'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  AppRailDestinationItems,
  AppRailDragOverlay,
  AppRailToolsDropOverlay
} from './AppRailDestinationItems'
import { appRailFocusedItem, appRailToolFocusId, handleAppRailKeyDown } from './app-rail-keyboard'
import {
  arrangeAppRailEntries,
  arrangeUnifiedAppRailItems,
  isAppRailToolOrderKey,
  parseAppRailDragId
} from './app-rail-order'
import { finishAppRailDrag, moveAppRailItemStep, resetAppRailToolOrder } from './app-rail-drag-end'

/** Icon-only app navigation below the titlebar; one tab stop, arrow keys move within it. */
export function AppRail({
  listVisible,
  style,
  toolsDockRef
}: {
  listVisible: boolean
  style?: React.CSSProperties
  toolsDockRef?: (node: HTMLDivElement | null) => void
}): React.JSX.Element {
  const popupSide = React.useContext(AppRailPopupSide)
  const railSide: ActivityBarSide = popupSide === 'left' ? 'right' : 'left'
  const hostedTools = useAppRailHostedTools(railSide)
  const t = useTranslate()
  const workspacesActive = useAppStore(isWorkspacesRailItemActive)
  const settingsActive = useAppStore((s) => s.activeView === 'settings')
  const shownDestinationsKey = useAppStore(selectShownRailDestinationsKey)
  const appRailOrder = useAppStore((s) => s.appRailOrder)
  const botsEnabled = useAppStore(selectBotsEnabled)
  const agentDashboardEnabled = useAppStore((s) => shouldShowAgentDashboardButton(s.settings))
  const agentDashboardOpen = useAppStore((s) => s.agentDashboardDrawerOpen)
  const botsDockedLeft = useAppStore(selectBotsDockedLeft)
  const canDockBotsLeft = useAppStore(
    (s) => s.activityBarPosition === 'side' && canShowRightSidebarForView(s.activeView)
  )
  const showBotsInAppRail = botsEnabled && !botsDockedLeft
  const sidebarSurface = useAppStore(selectSidebarSurface)
  const chatRailPanelActive = useAppStore(selectChatRailPanel)
  const chatInTools = useAppStore(
    (state) => state.activityBarPosition === 'side' && selectAgentTasksAvailable(state)
  )
  const listShowsBots = sidebarSurface === 'bots'
  const listShowsChat = sidebarSurface === 'chat'
  const workbenchActive = useAppStore((s) => s.activeView === 'workbench')
  const currentPage = useAppStore(selectCurrentRailDestination)
  const currentDestination: RailEntry | null = workspacesActive
    ? 'workspaces'
    : workbenchActive
      ? 'workbench'
      : chatRailPanelActive && !chatInTools
        ? 'chat'
        : sidebarSurface === 'bots'
          ? 'bots'
          : agentDashboardOpen
            ? 'agents'
            : currentPage
  const listShowsWorkspaces = sidebarSurface === 'workspaces' && !workbenchActive
  const listRegionPresent = useWorkspaceListRegionPresent()
  const setupProgress = useSetupGuideProgressSnapshot()
  // The account menu's Milestones row and ring read the app-wide setup reading; the rail runs no setup checks itself.
  const milestones = useMemo(
    () =>
      setupProgress?.ready && setupProgress.done < setupProgress.total
        ? { done: setupProgress.done, total: setupProgress.total }
        : null,
    [setupProgress]
  )
  // Milestones sits at the top of the account menu, so Help's own list leaves it out; the menu has its own groups, so
  // Help's rows come grouped. The rail owns the controller so its feedback dialog outlives the account menu closing.
  const help = useHelpMenuController(null, 'grouped')

  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  // Why stable: a new ref callback each render makes React detach (null) and reattach it, and those two setToolbar
  // calls schedule an extra rail render per update when the compiler is off (MIO_REACT_COMPILER=0).
  const attachToolbar = useCallback((node: HTMLDivElement | null) => {
    toolbarRef.current = node
    setToolbar(node)
  }, [])
  const [toolsDock, setToolsDock] = useState<HTMLDivElement | null>(null)
  const attachToolsDock = useCallback(
    (node: HTMLDivElement | null) => {
      setToolsDock(node)
      toolsDockRef?.(node)
    },
    [toolsDockRef]
  )
  // Focus ownership sampled at the moment a fold/unfold is about to commit; only that transition may recover it.
  const transitionOwnerRef = useRef<string | null>(null)
  const capacity = useAppRailSlotCapacity(
    toolbar,
    () => {
      transitionOwnerRef.current = toolbarRef.current
        ? railItemOwningFocus(toolbarRef.current)
        : null
    },
    toolsDock
  )
  // Customize can change the shown set with its menu open; sample focus before that commits, as for a fold.
  useLayoutEffect(
    () =>
      useAppStore.subscribe((state, prev) => {
        if (
          toolbarRef.current &&
          (state.settings !== prev.settings ||
            state.mioProfileAuthStatus !== prev.mioProfileAuthStatus ||
            state.activityBarSideById !== prev.activityBarSideById ||
            state.activityBarPosition !== prev.activityBarPosition ||
            state.activeView !== prev.activeView) &&
          (selectShownRailDestinationsKey(state) !== selectShownRailDestinationsKey(prev) ||
            selectBotsEnabled(state) !== selectBotsEnabled(prev) ||
            selectBotsDockedLeft(state) !== selectBotsDockedLeft(prev))
        ) {
          // A second change before the commit must not drop the owner the first one sampled.
          transitionOwnerRef.current =
            railItemOwningFocus(toolbarRef.current) ?? transitionOwnerRef.current
        }
      }),
    []
  )
  // Hidden destinations are left out before partitioning; hidden is never folded.
  const shownDestinations = shownRailDestinationsFromKey(shownDestinationsKey)
  const unsortedEntries: RailEntry[] = chatInTools
    ? ['workspaces', 'workbench']
    : ['workspaces', 'chat', 'workbench']
  if (showBotsInAppRail) {
    unsortedEntries.push('bots')
  }
  if (agentDashboardEnabled) {
    unsortedEntries.push('agents')
  }
  unsortedEntries.push(...shownDestinations)
  const unifiedItems = arrangeUnifiedAppRailItems(
    unsortedEntries,
    hostedTools?.items ?? [],
    appRailOrder,
    hostedTools?.isBotSurface ?? false
  )
  const {
    visible: railTopItems,
    folded: foldedItems,
    more: hasMoreMenu
  } = partitionUnifiedAppRailItems(unifiedItems, capacity)
  const destinationActive = (id: RailEntry): boolean => id === currentDestination

  const renderedItems: string[] = [
    ...railTopItems.map((item) =>
      item.kind === 'entry' ? item.id : appRailToolFocusId(item.tool.id)
    ),
    hasMoreMenu ? 'more' : 'customize',
    'account'
  ]
  const shownCurrentDestination =
    currentDestination && unsortedEntries.includes(currentDestination) ? currentDestination : null
  const topEntryIds = new Set(
    railTopItems.filter((item) => item.kind === 'entry').map((item) => item.id)
  )
  const activeItem: string | null = shownCurrentDestination
    ? topEntryIds.has(shownCurrentDestination)
      ? shownCurrentDestination
      : 'more'
    : settingsActive
      ? 'account'
      : null
  const [lastFocusedItem, setLastFocusedItem] = useState<string | null>(null)
  const tabStopItem =
    lastFocusedItem && renderedItems.includes(lastFocusedItem)
      ? lastFocusedItem
      : activeItem && renderedItems.includes(activeItem)
        ? activeItem
        : renderedItems[0]

  useAppRailFocusRecovery({
    toolbarRef,
    transitionOwnerRef,
    renderedItems,
    shownDestinationsKey,
    showBotsInAppRail
  })

  const navigationLabel = t('appRail.navigationLabel', 'App navigation')
  // The toolbar inside the landmark gets its own name so screen readers don't hear "App navigation" twice.
  const toolsLabel = t('appRail.toolsLabel', 'App tools')
  // The list rows' labels and icons, so the rail reads the same.
  const destinationLabel = (id: RailEntry): string => getRailEntryLabel(id, t)
  const activateEntry = (id: RailEntry): void => {
    if (id === 'workspaces') {
      navigateFromRail(() => activateWorkspacesRailItem(useAppStore))
      return
    }
    if (id === 'chat') {
      navigateFromRail(() => activateChatRailItem(useAppStore))
      return
    }
    if (id === 'workbench') {
      navigateFromRail(() => activateWorkbenchRailItem(useAppStore))
      return
    }
    if (id === 'bots') {
      navigateFromRail(() => activateBotsRailItem(useAppStore))
      return
    }
    if (id === 'agents') {
      navigateFromRail(() => activateAgentDashboardRailItem(useAppStore))
      return
    }
    activateRailDestination(id)
  }
  const shownDestinationSet = new Set<AppRailDestinationId>(shownDestinations)
  // Every page but Workspaces, in rail order, shown or not.
  const customizeRows: AppRailCustomizeRow[] = arrangeAppRailEntries(
    APP_RAIL_DESTINATION_IDS.filter((id) => id !== 'plugins' || !isWebClientLocation()),
    appRailOrder
  ).map((id) => ({
    id,
    label: destinationLabel(id),
    icon: renderRailEntryIcon(id, 14, undefined, 'size-3.5'),
    shown: shownDestinationSet.has(id),
    onToggle: () => setRailDestinationShown(id, !shownDestinationSet.has(id))
  }))
  const openSettings = (): void => useAppStore.getState().openSettingsPage()

  const allOrderKeys = unifiedItems.map((item) => item.orderKey)
  const visibleOrderKeys = railTopItems.map((item) => item.orderKey)
  const hasCustomToolOrder = appRailOrder.some(isAppRailToolOrderKey)

  const handleDragLabel = (id: string | number): string => {
    const entryId = parseAppRailDragId(id)
    if (entryId) {
      return destinationLabel(entryId)
    }
    return hostedTools?.allItems.find((item) => item.id === id)?.title ?? ''
  }

  const handleMoveItemStep = (orderKey: string, offset: -1 | 1): void =>
    moveAppRailItemStep(visibleOrderKeys, hostedTools, orderKey, offset)

  const handleDragEnd = (event: Parameters<typeof finishAppRailDrag>[0]): boolean =>
    finishAppRailDrag(event, allOrderKeys, hostedTools)

  const handleFocus = (event: React.FocusEvent<HTMLDivElement>): void => {
    const itemId = appRailFocusedItem(event)
    if (itemId) {
      setLastFocusedItem(itemId)
    }
  }

  return (
    <AppRailDndHost getLabel={handleDragLabel} onDragEnd={handleDragEnd}>
      <nav
        aria-label={navigationLabel}
        data-app-rail-nav={railSide}
        className={`relative flex min-h-0 w-10 flex-1 shrink-0 flex-col border-worktree-sidebar-border bg-worktree-sidebar ${popupSide === 'left' ? 'border-l' : 'border-r'}`}
        style={style}
      >
        {hostedTools ? (
          <AppRailToolsDropOverlay
            side={hostedTools.side}
            empty={hostedTools.items.length === 0 && !hostedTools.hiddenActiveItem}
          />
        ) : null}
        {/* Why pb-1: the account button lines up with the list footer icons and its focus ring stays unclipped. */}
        <div
          ref={attachToolbar}
          role="toolbar"
          aria-orientation="vertical"
          aria-label={toolsLabel}
          className="flex min-h-0 flex-1 flex-col items-center justify-between overflow-hidden pt-2 pb-1"
          onKeyDownCapture={(event) => handleAppRailKeyDown(event, toolbarRef.current)}
          onFocus={handleFocus}
        >
          <div className="flex min-h-0 w-full flex-col items-center">
            <div className="flex flex-col items-center gap-2.5">
              <AppRailDestinationItems
                items={railTopItems}
                hostedTools={hostedTools}
                destinationLabel={destinationLabel}
                destinationActive={destinationActive}
                listShowsWorkspaces={listShowsWorkspaces}
                listShowsChat={listShowsChat}
                listShowsBots={listShowsBots}
                workbenchActive={workbenchActive}
                listVisible={listVisible}
                listRegionPresent={listRegionPresent}
                tabStopItem={tabStopItem}
                canDockBotsLeft={canDockBotsLeft}
                hasCustomToolOrder={hasCustomToolOrder}
                activateEntry={activateEntry}
                onMoveBotsLeft={() => useAppStore.getState().setAppRailBotsSide('left')}
                onMoveItemStep={handleMoveItemStep}
                onResetToolOrder={resetAppRailToolOrder}
              />
              {hostedTools?.hiddenActiveItem && hostedTools.effectiveTab ? (
                <TopActivityOverflowMenu
                  items={[hostedTools.hiddenActiveItem]}
                  activeTab={hostedTools.effectiveTab}
                  onSelect={hostedTools.onSelect}
                  checksStatus={hostedTools.checksStatus}
                  arrangementItems={hostedTools.allItems}
                  activityBarPosition="side"
                  onChangeActivityBarPosition={(position) =>
                    position === 'top' && hostedTools.onUseTop()
                  }
                  isBotPage={hostedTools.isBotPage}
                  inAppRail
                />
              ) : null}
              {hasMoreMenu ? (
                <AppRailMoreMenu
                  tabStop={tabStopItem === 'more'}
                  customizeRows={customizeRows}
                  destinations={foldedItems.map((item) => {
                    if (item.kind === 'tool') {
                      const ToolIcon = item.tool.icon
                      return {
                        id: item.orderKey,
                        label: item.tool.title,
                        icon: <ToolIcon size={14} aria-hidden />,
                        current: hostedTools?.effectiveTab === item.tool.id,
                        onSelect: () => hostedTools?.onSelect(item.tool.id, false)
                      }
                    }
                    return {
                      id: item.id,
                      label: destinationLabel(item.id),
                      icon: renderRailEntryIcon(item.id, 14),
                      current: destinationActive(item.id),
                      // Automations focuses its own title when opened.
                      ownsFocusOnOpen: item.id === 'automations',
                      onSelect: () => activateEntry(item.id)
                    }
                  })}
                />
              ) : (
                <AppRailCustomizeMenu rows={customizeRows} tabStop={tabStopItem === 'customize'} />
              )}
            </div>
            <div
              ref={attachToolsDock}
              data-app-rail-tools-dock=""
              className="flex min-h-0 w-full flex-col items-center empty:hidden"
            />
          </div>
          <div className="flex flex-col items-center gap-2.5">
            <AppRailAccountMenu
              help={help}
              milestones={milestones}
              settingsActive={settingsActive}
              onOpenSettings={openSettings}
              tabStop={tabStopItem === 'account'}
            />
          </div>
          {/* Rendered outside the account menu so Send Feedback's dialog survives the menu closing. */}
          {help.dialog}
        </div>
      </nav>
      <AppRailDragOverlay labelFor={destinationLabel} />
    </AppRailDndHost>
  )
}
