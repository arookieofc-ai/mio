import React, { useMemo } from 'react'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { useHelpMenuController } from '@/components/sidebar/chrome/help-menu-controller'
import { useSetupGuideProgressSnapshot } from '@/components/setup-guide/setup-guide-progress-snapshot'
import { AppRailSide } from './AppRailSide'
import { WORKSPACE_LIST_REGION_ID } from './app-rail-layout'
import { useWorkspacePanelControls } from '@/components/editor/workspace-panel/workspace-panel-controls'
import { isWorkspacePanelView } from '@/components/editor/workspace-panel/workspace-panel-views'
import { renderRailEntryIcon, type RailEntry } from './app-rail-entry-icons'
import { selectBotsEnabled } from '@/lib/bot-feature-policy'
import { shouldShowAgentDashboardButton } from '@/components/sidebar/chrome/SidebarNav'
import { appRailItemSide } from '@/app-shell/workspace-docking'
import { AppRailDndHost, useAppRailHostedTools } from '@/app-shell/WorkspaceRailDndContext'
import { activityBarDockId } from '@/components/right-sidebar/activity-bar/activity-bar-docking'
import { activityBarDragName } from '@/components/right-sidebar/activity-bar/activity-bar-drag-announcements'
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
import type { AppRailCustomizeRow } from './AppRailCustomizeMenu'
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
import { AppRailDragOverlay } from './AppRailDestinationItems'
import {
  appRailDragId,
  arrangeAppRailEntries,
  arrangeUnifiedAppRailItems,
  isAppRailToolOrderKey,
  parseAppRailDragId
} from './app-rail-order'
import { finishAppRailDrag } from './app-rail-drag-end'

export function AppRail({
  listVisible,
  style,
  reserveTitlebar = false,
  workspaceChromeActive = false,
  leftRailRef,
  rightRailRef
}: {
  listVisible: boolean
  style?: React.CSSProperties
  reserveTitlebar?: boolean
  workspaceChromeActive?: boolean
  leftRailRef?: React.Ref<HTMLDivElement>
  rightRailRef?: React.Ref<HTMLDivElement>
}): React.JSX.Element {
  const t = useTranslate()
  const workspacesActive = useAppStore(isWorkspacesRailItemActive)
  const settingsActive = useAppStore((s) => s.activeView === 'settings')
  const shownDestinationsKey = useAppStore(selectShownRailDestinationsKey)
  const appRailOrder = useAppStore((s) => s.appRailOrder)
  const botsEnabled = useAppStore(selectBotsEnabled)
  const agentDashboardEnabled = useAppStore((s) => shouldShowAgentDashboardButton(s.settings))
  const agentDashboardOpen = useAppStore((s) => s.agentDashboardDrawerOpen)
  const sideById = useAppStore((s) => s.activityBarSideById)
  const panel = useWorkspacePanelControls()
  const leftTools = useAppRailHostedTools('left')
  const rightTools = useAppRailHostedTools('right')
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

  const shownDestinations = shownRailDestinationsFromKey(shownDestinationsKey)
  const unsortedEntries: RailEntry[] = ['workspaces', 'chat', 'workbench']
  if (botsEnabled) {
    unsortedEntries.push('bots')
  }
  if (agentDashboardEnabled) {
    unsortedEntries.push('agents')
  }
  unsortedEntries.push(...shownDestinations)
  if (workspaceChromeActive) {
    unsortedEntries.push(...panel.views.map((view) => view.id))
  }
  const sideOf = (id: RailEntry | 'account' | 'customize'): ActivityBarSide =>
    appRailItemSide(appRailDragId(id), sideById)
  const itemsFor = (side: ActivityBarSide) => {
    const tools = side === 'left' ? leftTools : rightTools
    return arrangeUnifiedAppRailItems(
      unsortedEntries.filter((id) => sideOf(id) === side),
      tools?.items ?? [],
      appRailOrder,
      tools?.isBotSurface
    )
  }
  const left = itemsFor('left')
  const right = itemsFor('right')
  const destinationActive = (id: RailEntry): boolean =>
    isWorkspacePanelView(id) ? panel.current?.view === id : id === currentDestination
  const entryControls = (id: RailEntry) => {
    if (isWorkspacePanelView(id)) {
      const expanded = panel.current?.view === id
      return { expanded, controls: expanded ? panel.regionId : undefined }
    }
    const ownsList =
      (id === 'workspaces' && listShowsWorkspaces) ||
      (id === 'chat' && listShowsChat && !workbenchActive) ||
      (id === 'bots' && listShowsBots && !workbenchActive) ||
      (id === 'workbench' && workbenchActive)
    return ownsList
      ? {
          expanded: listVisible,
          controls: listRegionPresent ? WORKSPACE_LIST_REGION_ID : undefined
        }
      : {}
  }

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
    if (isWorkspacePanelView(id)) {
      panel.toggle(id)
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
    if (entryId) {
      return destinationLabel(entryId)
    }
    if (id === activityBarDockId('left')) {
      return t('activityBar.leftTools', 'Tools on the left')
    }
    if (id === activityBarDockId('right')) {
      return t('activityBar.rightTools', 'Tools on the right')
    }
    if (id === appRailDragId('account')) {
      return t('appRail.account', 'Account')
    }
    if (id === appRailDragId('customize')) {
      return t('appRail.customize', 'Customize')
    }
    return activityBarDragName(leftTools?.allItems ?? rightTools?.allItems ?? [], id)
  }

  const handleDragEnd = (event: Parameters<typeof finishAppRailDrag>[0]): boolean => {
    if (!event.active.data.current?.appRailSide) {
      return false
    }
    const side = event.over?.data.current?.appRailSide
    if (side === 'left' || side === 'right') {
      const items = side === 'left' ? left : right
      finishAppRailDrag(
        event,
        side,
        items.map((item) => item.orderKey),
        side === 'left' ? leftTools : rightTools
      )
    }
    return true
  }

  const renderSide = (side: ActivityBarSide) => (
    <AppRailSide
      key={side}
      side={side}
      railRef={side === 'left' ? leftRailRef : rightRailRef}
      style={style}
      reserveTitlebar={reserveTitlebar}
      items={side === 'left' ? left : right}
      hostedTools={side === 'left' ? leftTools : rightTools}
      destinationLabel={destinationLabel}
      destinationActive={destinationActive}
      activateEntry={activateEntry}
      entryControls={entryControls}
      hasCustomToolOrder={appRailOrder.some(isAppRailToolOrderKey)}
      customizeRows={customizeRows}
      showCustomize={sideOf('customize') === side}
      account={
        sideOf('account') === side
          ? { help, milestones, settingsActive, onOpenSettings: openSettings }
          : null
      }
    />
  )

  return (
    <AppRailDndHost getLabel={handleDragLabel} onDragEnd={handleDragEnd}>
      {renderSide('left')}
      {renderSide('right')}
      {help.dialog}
      <AppRailDragOverlay />
    </AppRailDndHost>
  )
}
