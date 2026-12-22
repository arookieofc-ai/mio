import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import { useAppStore } from '@/store/index'
import { useShallow } from 'zustand/react/shallow'
import { getTopActivityBarLayout } from './activity-bar/activity-bar-overflow'
import { measureTabTitle } from './right-sidebar-tab-title-width'
import {
  RightSidebarSideActivityBar,
  useDockedLeftBotsRailEntry
} from './activity-bar/RightSidebarSideActivityBar'
import { activityBarSideFor } from './activity-bar/activity-bar-docking'
import { finishActivityBarDrag, SideActivityDragOverlay } from './activity-bar/activity-bar-drag'
import { activityOrderForPage, arrangeActivityItems } from './activity-bar/activity-bar-arrangement'
import { getActiveChecksStatus } from './checks-panel/status/active-checks-status'
import {
  clampRightSidebarPanelWidth,
  computeMaxRightSidebarPanelWidth
} from './layout/right-sidebar-width'
import { getRightSidebarActivityBarWidth } from './layout/right-sidebar-activity-bar-width'
import { RightSidebarRailDndHost } from '@/app-shell/WorkspaceRailDndContext'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { useMeasuredWidth } from './layout/right-sidebar-measured-width'
import { RightSidebarPanelSurface } from './right-sidebar-panel-surface'
import {
  isPairedWebClientWindow,
  shouldRenderDesktopWindowChrome
} from '@/app-shell/chrome/desktop-window-chrome'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { cancelActivityBarFocusHandoff } from './activity-bar/activity-bar-focus-handoff'
import {
  RIGHT_SIDEBAR_TOP_ACTIVITY_STRIP_PADDING,
  RIGHT_SIDEBAR_WINDOWS_TOP_ACTIVITY_STRIP_PADDING
} from './layout/right-sidebar-titlebar-drag-regions'
import { useRightSidebarActivityItems } from './activity-bar/use-right-sidebar-activity-items'
import { useRightSidebarTabRouting } from './activity-bar/use-right-sidebar-tab-routing'
import { resolveRightSidebarEffectiveTab } from './activity-bar/right-sidebar-effective-tab'
import { useWindowWidth } from './layout/use-window-width'
import { useBotPanelMemory } from '../bots/use-bot-panel-memory'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { selectWorktreeCreationSurfaceShown } from '@/lib/workspace/creation/worktree-creation-surface'
import { normalizeRightSidebarRoute } from '@/store/slices/right-sidebar/right-sidebar-route'

function RightSidebarInner({
  defaultSide,
  leftDock,
  leftRailDock,
  panelToolsRef,
  rightDock,
  rightRailDock
}: {
  defaultSide: ActivityBarSide
  leftDock: HTMLElement | null
  /** Defined when the left activity rail is hosted inside AppRail. */
  leftRailDock?: HTMLElement | null
  panelToolsRef?: React.Ref<HTMLDivElement>
  rightDock: HTMLElement | null
  /** Defined (`null` while AppRail mounts, then its tools dock element) when AppRail hosts right-docked tools. */
  rightRailDock?: HTMLElement | null
}): React.JSX.Element {
  useUiLanguageRevision()
  useBotPanelMemory()
  const islands = useAppStore((s) => s.settings?.workbenchLayout !== 'classic')
  const hasDesktopWindowChrome =
    !islands &&
    shouldRenderDesktopWindowChrome({
      platform: getRendererAppPlatform(),
      isWebClient: isPairedWebClientWindow()
    })
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const rightSidebarTab = useAppStore((s) => s.rightSidebarTab)
  const rightSidebarOpenBySide = useAppStore((s) => s.rightSidebarOpenBySide)
  const rightSidebarTabBySide = useAppStore((s) => s.rightSidebarTabBySide)
  const routeRequestId = useAppStore((s) => s.rightSidebarRouteRequestId)
  const routeFocusesVaultSearch = useAppStore((s) => s.rightSidebarRouteFocusesVaultSearch)
  const settingsFocusRequested = useAppStore((s) => s.aiVaultSearchFocusRequested)
  const lastRouteRequestId = useRef(routeRequestId)
  const [focusVaultSearch, setFocusVaultSearch] = useState(false)
  const userRightSidebarWidth = useAppStore((s) => s.rightSidebarWidth)
  const captureWidth = usePluginViewCaptureStore((s) => s.panelWidth)
  const rightSidebarWidth = captureWidth ?? userRightSidebarWidth
  const setRightSidebarWidth = useAppStore((s) => s.setRightSidebarWidth)
  const setRightSidebarSideOpen = useAppStore((s) => s.setRightSidebarSideOpen)
  const setRightSidebarSideTab = useAppStore((s) => s.setRightSidebarSideTab)

  const creatingWorktree = useAppStore(selectWorktreeCreationSurfaceShown)
  const checksStatus = useAppStore((s) =>
    s.rightSidebarOpen && !creatingWorktree ? getActiveChecksStatus(s) : null
  )
  const activityBarPosition = useAppStore((s) => s.activityBarPosition)
  const vertical = activityBarPosition === 'side'
  const setActivityBarPosition = useAppStore((s) => s.setActivityBarPosition)
  const [topActivityStripWidth, setTopActivityStripWidth] = useState<number | null>(null)
  const {
    visibleItems: availableItems,
    activeFolderWorkspaceKey,
    pluginSystemEnabled,
    pluginFetchStatus,
    installedPluginTabKeys,
    isBotPage,
    isBotSurface
  } = useRightSidebarActivityItems({ rightSidebarOpen, keepRailVisible: vertical })
  const setRightSidebarIsBotSurface = useAppStore((s) => s.setRightSidebarIsBotSurface)
  useLayoutEffect(() => {
    setRightSidebarIsBotSurface(isBotSurface)
    return () => setRightSidebarIsBotSurface(false)
  }, [isBotSurface, setRightSidebarIsBotSurface])
  const dockedLeftBots = useDockedLeftBotsRailEntry(vertical)
  const { effectiveTab: routedEffectiveTab, selectActivityTab: selectRoutedActivityTab } =
    useRightSidebarTabRouting({
      visibleItems: availableItems,
      activeFolderWorkspaceKey,
      pluginSystemEnabled,
      pluginFetchStatus,
      installedPluginTabKeys,
      isBotPage,
      toggleActiveTool: vertical
    })
  const { order, botOrder, hidden, sideById } = useAppStore(
    useShallow((s) => ({
      order: s.activityBarOrder,
      botOrder: s.activityBarBotOrder,
      hidden: s.activityBarHidden,
      sideById: s.activityBarSideById
    }))
  )
  const setSide = useAppStore((s) => s.setActivityBarSide)
  const openBySide = rightSidebarOpenBySide ?? { left: false, right: rightSidebarOpen }
  const leftTab = rightSidebarTabBySide?.left ?? rightSidebarTab
  const rightTab = rightSidebarTabBySide?.right ?? rightSidebarTab
  const selectActivityTab = useCallback(
    (tab: typeof routedEffectiveTab, fromKeyboard: boolean): void => {
      if (!vertical) {
        selectRoutedActivityTab(tab, fromKeyboard)
        return
      }
      const state = useAppStore.getState()
      const targetSide = activityBarSideFor(
        tab,
        state.activityBarSideById,
        defaultSide,
        state.rightSidebarIsBotSurface
      )
      const currentTab = state.rightSidebarTabBySide?.[targetSide] ?? state.rightSidebarTab
      const open = state.rightSidebarOpenBySide?.[targetSide] === true
      if (open && currentTab === tab) {
        state.setRightSidebarSideOpen(targetSide, false)
        return
      }
      if (tab === 'explorer') {
        state.showRightSidebarFiles()
        return
      }
      setRightSidebarSideTab(targetSide, tab, { focusVaultSearch: fromKeyboard })
    },
    [defaultSide, selectRoutedActivityTab, setRightSidebarSideTab, vertical]
  )
  const activePanelSide = vertical
    ? activityBarSideFor(routedEffectiveTab, sideById, defaultSide, isBotSurface)
    : defaultSide
  const effectiveTabBySide = useMemo(() => {
    const resolveForSide = (side: ActivityBarSide): typeof routedEffectiveTab => {
      const storedTab = side === 'left' ? leftTab : rightTab
      const normalizedTab = normalizeRightSidebarRoute(
        storedTab,
        storedTab === 'explorer' ? useAppStore.getState().rightSidebarExplorerView : undefined,
        {
          installedPluginTabKeys:
            pluginSystemEnabled && pluginFetchStatus === 'ready'
              ? installedPluginTabKeys
              : undefined
        }
      ).rightSidebarTab
      return resolveRightSidebarEffectiveTab({
        normalizedActiveTab: normalizedTab,
        visibleItems: availableItems,
        activeFolderWorkspaceKey,
        rememberedFolderTab: null,
        leadWithFirstTab: isBotPage
      })
    }
    return {
      left: resolveForSide('left'),
      right: resolveForSide('right')
    }
  }, [
    activeFolderWorkspaceKey,
    installedPluginTabKeys,
    isBotPage,
    pluginFetchStatus,
    pluginSystemEnabled,
    leftTab,
    rightTab,
    availableItems
  ])
  const orderedItems = useMemo(
    () =>
      arrangeActivityItems(availableItems, activityOrderForPage({ order, botOrder }, isBotPage)),
    [availableItems, order, botOrder, isBotPage]
  )
  const visibleItems = useMemo(
    () => orderedItems.filter((item) => !hidden.includes(item.id) || !item.pluginKey),
    [orderedItems, hidden]
  )
  const hiddenActiveItemBySide = useMemo(
    () => ({
      left: orderedItems.find(
        (item) => item.id === effectiveTabBySide.left && hidden.includes(item.id) && item.pluginKey
      ),
      right: orderedItems.find(
        (item) => item.id === effectiveTabBySide.right && hidden.includes(item.id) && item.pluginKey
      )
    }),
    [effectiveTabBySide.left, effectiveTabBySide.right, hidden, orderedItems]
  )
  useEffect(() => cancelActivityBarFocusHandoff, [])
  useEffect(() => {
    if (lastRouteRequestId.current === routeRequestId) {
      if (!rightSidebarOpen || creatingWorktree || routedEffectiveTab !== 'vault') {
        setFocusVaultSearch(false)
      }
      return
    }
    lastRouteRequestId.current = routeRequestId
    setFocusVaultSearch(
      routeFocusesVaultSearch &&
        rightSidebarOpen &&
        !creatingWorktree &&
        rightSidebarTab === 'vault' &&
        routedEffectiveTab === 'vault' &&
        !settingsFocusRequested
    )
  }, [
    routeRequestId,
    rightSidebarOpen,
    rightSidebarTab,
    routedEffectiveTab,
    creatingWorktree,
    settingsFocusRequested,
    routeFocusesVaultSearch
  ])
  useEffect(() => {
    if (!focusVaultSearch) {
      return
    }
    const cancel = (): void => setFocusVaultSearch(false)
    document.addEventListener('pointerdown', cancel, true)
    document.addEventListener('keydown', cancel, true)
    return () => {
      document.removeEventListener('pointerdown', cancel, true)
      document.removeEventListener('keydown', cancel, true)
    }
  }, [focusVaultSearch])
  const rightInAppRail = rightRailDock !== undefined
  const leftInAppRail = leftRailDock !== undefined
  const itemsForSide = (side: ActivityBarSide) =>
    visibleItems.filter(
      (item) => activityBarSideFor(item.id, sideById, defaultSide, isBotSurface) === side
    )
  const leftItems = itemsForSide('left')
  const rightItems = itemsForSide('right')
  const activityBarSideWidth = getRightSidebarActivityBarWidth({
    vertical,
    leftInAppRail,
    rightInAppRail,
    panelToolsOnLeft: panelToolsRef !== undefined && activePanelSide === 'left',
    panelToolsOnRight: panelToolsRef !== undefined && activePanelSide === 'right',
    leftItemCount: leftItems.length,
    rightItemCount: rightItems.length,
    hasDockedLeftBots: dockedLeftBots !== undefined,
    hasHiddenActiveLeftItem: hiddenActiveItemBySide.left !== undefined,
    hasHiddenActiveRightItem: hiddenActiveItemBySide.right !== undefined
  })
  const windowWidth = useWindowWidth()
  const maxWidth = computeMaxRightSidebarPanelWidth(windowWidth, activityBarSideWidth)
  const renderedRightSidebarWidth = clampRightSidebarPanelWidth(
    rightSidebarWidth,
    windowWidth,
    activityBarSideWidth
  )
  const topActivityStripRef = useMeasuredWidth(setTopActivityStripWidth)
  const topActivityLayout = useMemo(
    () =>
      getTopActivityBarLayout(
        visibleItems,
        topActivityStripWidth,
        routedEffectiveTab,
        hasDesktopWindowChrome && activePanelSide === 'right'
          ? RIGHT_SIDEBAR_WINDOWS_TOP_ACTIVITY_STRIP_PADDING
          : RIGHT_SIDEBAR_TOP_ACTIVITY_STRIP_PADDING,
        measureTabTitle,
        Boolean(hiddenActiveItemBySide.left || hiddenActiveItemBySide.right)
      ),
    [
      visibleItems,
      topActivityStripWidth,
      routedEffectiveTab,
      hasDesktopWindowChrome,
      activePanelSide,
      hiddenActiveItemBySide
    ]
  )
  const handleMoveItem = (tab: typeof routedEffectiveTab, targetSide: ActivityBarSide): void =>
    setSide(tab, targetSide, { isBotSurface })
  const panelHeaderProps = {
    hasDesktopWindowChrome: hasDesktopWindowChrome && activePanelSide === 'right',
    atWindowEdge: !islands && activePanelSide === 'right',
    topActivityStripRef,
    topActivityLayout,
    effectiveTab: routedEffectiveTab,
    onSelectTab: selectActivityTab,
    checksStatus,
    closeButton: null,
    activityBarPosition,
    onChangeActivityBarPosition: setActivityBarPosition,
    arrangementItems: orderedItems,
    hiddenActiveItem: hiddenActiveItemBySide[activePanelSide],
    isBotPage
  }
  const renderRail = (
    railSide: ActivityBarSide,
    dock: HTMLElement | null,
    inAppRail = false
  ): React.ReactNode => {
    if (!vertical) {
      return null
    }
    const rail = (
      <RightSidebarSideActivityBar
        side={railSide}
        panelToolsRef={railSide === activePanelSide ? panelToolsRef : undefined}
        items={railSide === 'left' ? leftItems : rightItems}
        allItems={orderedItems}
        effectiveTab={openBySide[railSide] ? effectiveTabBySide[railSide] : null}
        hiddenActiveItem={openBySide[railSide] ? hiddenActiveItemBySide[railSide] : undefined}
        isBotPage={isBotPage}
        isBotSurface={isBotSurface}
        checksStatus={checksStatus}
        inAppRail={inAppRail}
        dockedBots={railSide === 'left' ? dockedLeftBots : undefined}
        onSelect={selectActivityTab}
        onUseTop={() => setActivityBarPosition('top')}
        onMoveItem={handleMoveItem}
      />
    )
    return inAppRail ? rail : dock ? createPortal(rail, dock) : null
  }
  const panelSurface = (panelSide: ActivityBarSide): React.JSX.Element => {
    const panelEffectiveTab = vertical ? effectiveTabBySide[panelSide] : routedEffectiveTab
    const panelOpen = vertical ? openBySide[panelSide] : rightSidebarOpen
    const panelProjectHeader =
      islands && vertical && panelEffectiveTab === 'explorer' && !creatingWorktree
    return (
      <RightSidebarPanelSurface
        side={panelSide}
        open={panelOpen}
        effectiveTab={panelEffectiveTab}
        panelDock={panelSide === 'left' ? leftDock : rightDock}
        islands={islands}
        projectHeader={panelProjectHeader}
        creatingWorktree={creatingWorktree}
        rightSidebarWidth={renderedRightSidebarWidth}
        maxWidth={maxWidth}
        setRightSidebarWidth={setRightSidebarWidth}
        topActivityProps={
          vertical
            ? {
                ...panelHeaderProps,
                hasDesktopWindowChrome: hasDesktopWindowChrome && panelSide === 'right',
                atWindowEdge: !islands && panelSide === 'right',
                effectiveTab: panelEffectiveTab,
                hiddenActiveItem: hiddenActiveItemBySide[panelSide]
              }
            : panelHeaderProps
        }
        focusVaultSearch={focusVaultSearch && panelEffectiveTab === routedEffectiveTab}
        onVaultSearchFocusHandled={() => setFocusVaultSearch(false)}
        onToggle={() => setRightSidebarSideOpen(panelSide, false)}
      />
    )
  }
  return (
    <RightSidebarRailDndHost
      orderedItems={orderedItems}
      onDragEnd={(event) =>
        finishActivityBarDrag(
          event,
          visibleItems,
          vertical ? null : new Set(topActivityLayout.visibleItems.map((item) => item.id)),
          defaultSide,
          isBotPage,
          isBotSurface
        )
      }
    >
      {vertical ? panelSurface('left') : panelSurface(defaultSide)}
      {vertical ? panelSurface('right') : null}
      {renderRail('left', leftInAppRail ? leftRailDock : leftDock, leftInAppRail)}
      {renderRail('right', rightInAppRail ? rightRailDock : rightDock, rightInAppRail)}
      {vertical ? <SideActivityDragOverlay items={visibleItems} /> : null}
    </RightSidebarRailDndHost>
  )
}
export default React.memo(RightSidebarInner)
