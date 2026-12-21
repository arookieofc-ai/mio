import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DragEndEvent } from '@dnd-kit/core'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { useHelpMenuController } from '@/components/sidebar/chrome/help-menu-controller'
import { useSetupGuideProgressSnapshot } from '@/components/setup-guide/setup-guide-progress-snapshot'
import { AppRailPopupSide } from './app-rail-popup-side'
import { renderRailEntryIcon, type RailEntry } from './app-rail-entry-icons'
import { selectBotsEnabled } from '@/lib/bot-feature-policy'
import { shouldShowAgentDashboardButton } from '@/components/sidebar/chrome/SidebarNav'
import { APP_RAIL_BOTS_DOCK_ID, selectBotsDockedLeft } from '@/app-shell/workspace-docking'
import { AppRailDndHost } from '@/app-shell/WorkspaceRailDndContext'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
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
import { selectChatRailPanel } from '@/app-shell/sidebar-chat-dock'
import { APP_RAIL_ITEM_ATTRIBUTE, type AppRailItemId } from './AppRailButton'
import { AppRailMoreMenu, useAppRailSlotCapacity } from './AppRailMoreMenu'
import { AppRailCustomizeMenu, type AppRailCustomizeRow } from './AppRailCustomizeMenu'
import { AppRailAccountMenu } from './AppRailAccountMenu'
import { partitionAppRail } from './app-rail-overflow'
import { railItemOwningFocus } from './app-rail-focus-ownership'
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
import { getTitlebarSidebarToggle } from '@/app-shell/chrome/titlebar-sidebar-toggle-ref'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { AppRailDestinationItems, AppRailDragOverlay } from './AppRailDestinationItems'
import { appRailFocusedItem, handleAppRailKeyDown } from './app-rail-keyboard'
import {
  arrangeAppRailEntries,
  parseAppRailDragId,
  placeAppRailOrder,
  reorderAppRailOrder
} from './app-rail-order'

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
  const listShowsBots = sidebarSurface === 'bots'
  const listShowsChat = sidebarSurface === 'chat'
  const workbenchActive = useAppStore((s) => s.activeView === 'workbench')
  const currentPage = useAppStore(selectCurrentRailDestination)
  const currentDestination: RailEntry | null = workspacesActive
    ? 'workspaces'
    : workbenchActive
      ? 'workbench'
      : chatRailPanelActive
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
  const transitionOwnerRef = useRef<AppRailItemId | null>(null)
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
  const unsortedEntries: RailEntry[] = ['workspaces', 'chat', 'workbench']
  if (showBotsInAppRail) {
    unsortedEntries.push('bots')
  }
  if (agentDashboardEnabled) {
    unsortedEntries.push('agents')
  }
  unsortedEntries.push(...shownDestinations)
  const railEntries = arrangeAppRailEntries(unsortedEntries, appRailOrder)
  const partition = partitionAppRail(Math.max(0, railEntries.length - 1), capacity)
  const shownTopCount = Math.min(railEntries.length, 1 + partition.shownDestinations)
  const railTopEntries = railEntries.slice(0, shownTopCount)
  const foldedDestinations = railEntries.slice(shownTopCount)
  const destinationActive = (id: RailEntry): boolean => id === currentDestination

  const renderedItems: AppRailItemId[] = [
    ...railTopEntries,
    partition.more ? 'more' : 'customize',
    'account'
  ]
  const shownCurrentDestination =
    currentDestination && railEntries.includes(currentDestination) ? currentDestination : null
  const activeItem: AppRailItemId | null = shownCurrentDestination
    ? railTopEntries.includes(shownCurrentDestination)
      ? shownCurrentDestination
      : 'more'
    : settingsActive
      ? 'account'
      : null
  const [lastFocusedItem, setLastFocusedItem] = useState<AppRailItemId | null>(null)
  const tabStopItem =
    lastFocusedItem && renderedItems.includes(lastFocusedItem)
      ? lastFocusedItem
      : activeItem && renderedItems.includes(activeItem)
        ? activeItem
        : renderedItems[0]

  const renderedKey = renderedItems.join(',')
  const renderedItemsRef = useRef(renderedItems)
  // An owner whose recovery frame has not run yet; a change that cancels the frame must hand it to the next one.
  const pendingRecoveryOwnerRef = useRef<AppRailItemId | null>(null)
  useLayoutEffect(() => {
    renderedItemsRef.current = renderedItems
  })
  // If the transition removed the focused button or its open menu, focus its new home: the button itself if it is
  // still rendered, else the "…" slot (More it folded into, or Customize/More swapping forms). Connected focus stays.
  useLayoutEffect(() => {
    const owner = transitionOwnerRef.current ?? pendingRecoveryOwnerRef.current
    transitionOwnerRef.current = null
    pendingRecoveryOwnerRef.current = owner
    if (!owner) {
      return
    }
    const frame = requestAnimationFrame(() => {
      pendingRecoveryOwnerRef.current = null
      const active = document.activeElement
      if (active && active !== document.body && active.isConnected) {
        return
      }
      const rendered = renderedItemsRef.current
      const home = rendered.includes(owner)
        ? owner
        : rendered.includes('more')
          ? 'more'
          : 'customize'
      toolbarRef.current
        ?.querySelector<HTMLElement>(`[${APP_RAIL_ITEM_ATTRIBUTE}="${home}"]`)
        ?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
    // The shown set is a dep so a sample taken for a change that moved nothing on the rail is consumed, not kept.
  }, [renderedKey, shownDestinationsKey, showBotsInAppRail])

  // Turning the experiment off unmounts the rail (cleanup runs before its nodes leave the DOM): if a rail button or a
  // menu opened from one has focus, hand it to the titlebar's sidebar toggle, else blur. Other focus is untouched.
  useLayoutEffect(() => {
    const ownedToolbar = toolbarRef.current
    return () => {
      if (!ownedToolbar || railItemOwningFocus(ownedToolbar) === null) {
        return
      }
      const fallback = getTitlebarSidebarToggle()
      if (fallback) {
        fallback.focus({ preventScroll: true })
      } else {
        const active = document.activeElement
        if (active instanceof HTMLElement) {
          active.blur()
        }
      }
    }
  }, [])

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

  const handleDragLabel = (id: string | number): string => {
    const entryId = parseAppRailDragId(id)
    return entryId ? destinationLabel(entryId) : ''
  }

  const handleDragEnd = (event: DragEndEvent): boolean => {
    const { active, over } = event
    const activeEntry = parseAppRailDragId(active.id)
    if (!activeEntry) {
      return false
    }
    if (!over || active.id === over.id) {
      return true
    }
    const overEntry = parseAppRailDragId(over.id)
    if (!overEntry) {
      return active.id !== APP_RAIL_BOTS_DOCK_ID
    }
    const state = useAppStore.getState()
    if (active.id === APP_RAIL_BOTS_DOCK_ID && selectBotsDockedLeft(state)) {
      state.setAppRailBotsSide('right')
      state.setAppRailOrder(
        placeAppRailOrder(railTopEntries, state.appRailOrder, 'bots', overEntry)
      )
      return true
    }
    const nextOrder = reorderAppRailOrder(
      railTopEntries,
      state.appRailOrder,
      activeEntry,
      overEntry
    )
    if (nextOrder) {
      state.setAppRailOrder(nextOrder)
    }
    return true
  }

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
        data-app-rail-nav={popupSide === 'left' ? 'right' : 'left'}
        className={`relative flex min-h-0 w-10 flex-1 shrink-0 flex-col border-worktree-sidebar-border bg-worktree-sidebar ${popupSide === 'left' ? 'border-l' : 'border-r'}`}
        style={style}
      >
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
                entries={railTopEntries}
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
                activateEntry={activateEntry}
                onMoveBotsLeft={() => useAppStore.getState().setAppRailBotsSide('left')}
              />
              {partition.more ? (
                <AppRailMoreMenu
                  tabStop={tabStopItem === 'more'}
                  customizeRows={customizeRows}
                  destinations={foldedDestinations.map((id) => ({
                    id,
                    label: destinationLabel(id),
                    icon: renderRailEntryIcon(id, 14),
                    current: destinationActive(id),
                    // Automations focuses its own title when opened.
                    ownsFocusOnOpen: id === 'automations',
                    onSelect: () => activateEntry(id)
                  }))}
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
