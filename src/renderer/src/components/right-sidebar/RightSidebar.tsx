import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import { useAppStore } from '@/store/index'
import { useShallow } from 'zustand/react/shallow'
import { getTopActivityBarLayout } from './activity-bar/activity-bar-overflow'
import { measureTabTitle } from './right-sidebar-tab-title-width'
import { RightSidebarSideActivityBar } from './activity-bar/RightSidebarSideActivityBar'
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
import { activityBarItemId, DEFAULT_TOOLS_PANEL_SIDE } from '@/app-shell/workspace-docking'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { useMeasuredWidth } from './layout/right-sidebar-measured-width'
import { RightSidebarPanelSurface } from './right-sidebar-panel-surface'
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
  chatPanelRef,
  leftDock,
  leftRailDock,
  panelToolsRef,
  rightDock,
  rightRailDock
}: {
  chatPanelRef?: React.Ref<HTMLDivElement>
  leftDock: HTMLElement | null
  /** Defined when the left activity rail is hosted inside AppRail. */
  leftRailDock?: HTMLElement | null
  panelToolsRef?: React.Ref<HTMLDivElement>
  rightDock: HTMLElement | null
  /** Defined when AppRail hosts right-docked tools. Null while the rail is empty or mounting. */
  rightRailDock?: HTMLElement | null
}): React.JSX.Element {
  const defaultSide = DEFAULT_TOOLS_PANEL_SIDE
  useUiLanguageRevision()
  useBotPanelMemory()
  const islands = true
  const hasDesktopWindowChrome = false
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const rightSidebarTab = useAppStore((s) => s.rightSidebarTab)
  const rightSidebarOpenBySide = useAppStore((s) => s.rightSidebarOpenBySide)
  const rightSidebarTabBySide = useAppStore((s) => s.rightSidebarTabBySide)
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
        undefined,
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
      setRightSidebarSideTab(targetSide, tab)
    },
    [defaultSide, selectRoutedActivityTab, setRightSidebarSideTab, vertical]
  )
  const activePanelSide = vertical
    ? activityBarSideFor(routedEffectiveTab, sideById, undefined, isBotSurface)
    : defaultSide
  const checksItem = availableItems.find((item) => item.id === 'checks' || item.id === 'pr-checks')
  const orderedItems = useMemo(
    () =>
      arrangeActivityItems(
        availableItems.filter(
          (item) => item.id !== 'vault' && activityBarItemId(item.id) === item.id
        ),
        activityOrderForPage({ order, botOrder }, isBotPage)
      ),
    [availableItems, order, botOrder, isBotPage]
  )
  const visibleItems = useMemo(
    () => orderedItems.filter((item) => !hidden.includes(item.id) || !item.pluginKey),
    [orderedItems, hidden]
  )
  const leftItems = useMemo(
    () =>
      visibleItems.filter(
        (item) => activityBarSideFor(item.id, sideById, undefined, isBotSurface) === 'left'
      ),
    [visibleItems, sideById, isBotSurface]
  )
  const rightItems = useMemo(
    () =>
      visibleItems.filter(
        (item) => activityBarSideFor(item.id, sideById, undefined, isBotSurface) === 'right'
      ),
    [visibleItems, sideById, isBotSurface]
  )
  const effectiveTabBySide = useMemo(() => {
    const resolveForSide = (side: ActivityBarSide): typeof routedEffectiveTab => {
      const storedTab = side === 'left' ? leftTab : rightTab
      const sideAvailable = availableItems.filter(
        (item) => activityBarSideFor(item.id, sideById, undefined, isBotSurface) === side
      )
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
        visibleItems: sideAvailable.length > 0 ? sideAvailable : availableItems,
        activeFolderWorkspaceKey,
        rememberedFolderTab: null,
        leadWithFirstTab: isBotPage || side === 'right'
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
    isBotSurface,
    pluginFetchStatus,
    pluginSystemEnabled,
    leftTab,
    rightTab,
    sideById,
    availableItems
  ])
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
  const historyOpen = vertical
    ? (openBySide.left && leftTab === 'vault') || (openBySide.right && rightTab === 'vault')
    : rightSidebarOpen && routedEffectiveTab === 'vault'
  useLayoutEffect(() => {
    if (historyOpen) {
      useAppStore.getState().showSessionHistory()
    }
  }, [historyOpen])
  const leftInAppRail = leftRailDock !== undefined
  const rightInAppRail = rightRailDock !== undefined
  const activityBarSideWidth = getRightSidebarActivityBarWidth({
    vertical,
    leftAppRailVisible: leftInAppRail ? leftRailDock !== null : undefined,
    rightAppRailVisible: rightInAppRail ? rightRailDock !== null : undefined,
    panelToolsOnLeft: panelToolsRef !== undefined && activePanelSide === 'left',
    panelToolsOnRight: panelToolsRef !== undefined && activePanelSide === 'right',
    leftItemCount: leftItems.length,
    rightItemCount: rightItems.length,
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
        activityBarItemId(routedEffectiveTab),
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
    effectiveTab: activityBarItemId(routedEffectiveTab),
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
        effectiveTab={openBySide[railSide] ? activityBarItemId(effectiveTabBySide[railSide]) : null}
        hiddenActiveItem={openBySide[railSide] ? hiddenActiveItemBySide[railSide] : undefined}
        isBotPage={isBotPage}
        isBotSurface={isBotSurface}
        checksStatus={checksStatus}
        inAppRail={inAppRail}
        onSelect={(tab, keyboard) => {
          const panel = effectiveTabBySide[railSide]
          selectActivityTab(tab === activityBarItemId(panel) ? panel : tab, keyboard)
        }}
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
        chatPanelRef={chatPanelRef}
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
                effectiveTab: activityBarItemId(panelEffectiveTab),
                hiddenActiveItem: hiddenActiveItemBySide[panelSide]
              }
            : panelHeaderProps
        }
        checksItem={checksItem}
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
          undefined,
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
