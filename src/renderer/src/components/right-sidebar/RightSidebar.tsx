import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import { RightSidebarToggle } from '@/app-shell/chrome/RightSidebarToggle'
import { useAppStore } from '@/store/index'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@/lib/class-names'
import { useSidebarResize } from '@/hooks/useSidebarResize'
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
  RIGHT_SIDEBAR_MIN_WIDTH,
  clampRightSidebarPanelWidth,
  computeMaxRightSidebarPanelWidth
} from './layout/right-sidebar-width'
import { getRightSidebarActivityBarWidth } from './layout/right-sidebar-activity-bar-width'
import { RightSidebarRailDndHost } from '@/app-shell/WorkspaceRailDndContext'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { RightSidebarPanelContent } from './right-sidebar-panel-content'
import { useMeasuredWidth } from './layout/right-sidebar-measured-width'
import { PanelDragHandleBand } from '../pane-resize/PaneSplitResizeHandle'
import { RightSidebarGutterResizeProvider } from './layout/right-sidebar-gutter-resize'
import { RightSidebarPanelHeader } from './layout/RightSidebarPanelHeader'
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
import { useWindowWidth } from './layout/use-window-width'
import { useBotPanelMemory } from '../bots/use-bot-panel-memory'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { selectWorktreeCreationSurfaceShown } from '@/lib/workspace/creation/worktree-creation-surface'

function RightSidebarInner({
  defaultSide,
  leftDock,
  panelToolsRef,
  rightDock,
  rightRailDock
}: {
  defaultSide: ActivityBarSide
  leftDock: HTMLElement | null
  panelToolsRef?: React.Ref<HTMLDivElement>
  rightDock: HTMLElement | null
  /** Defined (`null` while AppRail mounts, then its tools dock element) when AppRail hosts right-docked tools. */
  rightRailDock?: HTMLElement | null
}): React.JSX.Element {
  const t = useTranslate()
  const [panelHost] = useState(() => {
    const host = document.createElement('div')
    host.className = 'flex min-h-0 shrink-0'
    return host
  })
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
  const routeRequestId = useAppStore((s) => s.rightSidebarRouteRequestId)
  const routeFocusesVaultSearch = useAppStore((s) => s.rightSidebarRouteFocusesVaultSearch)
  const settingsFocusRequested = useAppStore((s) => s.aiVaultSearchFocusRequested)
  const lastRouteRequestId = useRef(routeRequestId)
  const [focusVaultSearch, setFocusVaultSearch] = useState(false)
  const userRightSidebarWidth = useAppStore((s) => s.rightSidebarWidth)
  const captureWidth = usePluginViewCaptureStore((s) => s.panelWidth)
  const rightSidebarWidth = captureWidth ?? userRightSidebarWidth
  const setRightSidebarWidth = useAppStore((s) => s.setRightSidebarWidth)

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
  const { effectiveTab, selectActivityTab } = useRightSidebarTabRouting({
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
  const side = vertical
    ? activityBarSideFor(effectiveTab, sideById, defaultSide, isBotSurface)
    : defaultSide
  const onLeft = side === 'left'
  const panelDock = onLeft ? leftDock : rightDock
  useLayoutEffect(() => {
    if (!panelDock) {
      return
    }
    panelDock.appendChild(panelHost)
    return () => panelHost.remove()
  }, [panelDock, panelHost])
  const orderedItems = useMemo(
    () =>
      arrangeActivityItems(availableItems, activityOrderForPage({ order, botOrder }, isBotPage)),
    [availableItems, order, botOrder, isBotPage]
  )
  const visibleItems = useMemo(
    () => orderedItems.filter((item) => !hidden.includes(item.id) || !item.pluginKey),
    [orderedItems, hidden]
  )
  const hiddenActiveItem = orderedItems.find(
    (item) => item.id === effectiveTab && hidden.includes(item.id) && item.pluginKey
  )
  useEffect(() => cancelActivityBarFocusHandoff, [])
  useEffect(() => {
    if (lastRouteRequestId.current === routeRequestId) {
      if (!rightSidebarOpen || creatingWorktree || effectiveTab !== 'vault') {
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
        effectiveTab === 'vault' &&
        !settingsFocusRequested
    )
  }, [
    routeRequestId,
    rightSidebarOpen,
    rightSidebarTab,
    effectiveTab,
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
  const leftItems = visibleItems.filter(
    (item) => activityBarSideFor(item.id, sideById, defaultSide, isBotSurface) === 'left'
  )
  const rightItems = visibleItems.filter(
    (item) => activityBarSideFor(item.id, sideById, defaultSide, isBotSurface) === 'right'
  )
  const activityBarSideWidth = getRightSidebarActivityBarWidth({
    vertical,
    rightInAppRail,
    panelToolsOnLeft: panelToolsRef !== undefined && side === 'left',
    panelToolsOnRight: panelToolsRef !== undefined && side === 'right',
    leftItemCount: leftItems.length,
    rightItemCount: rightItems.length,
    hasDockedLeftBots: dockedLeftBots !== undefined,
    hasHiddenActiveLeftItem: hiddenActiveItem !== undefined && onLeft,
    hasHiddenActiveRightItem: hiddenActiveItem !== undefined && !onLeft
  })
  const windowWidth = useWindowWidth()
  const maxWidth = computeMaxRightSidebarPanelWidth(windowWidth, activityBarSideWidth)
  const renderedRightSidebarWidth = clampRightSidebarPanelWidth(
    rightSidebarWidth,
    windowWidth,
    activityBarSideWidth
  )

  const { containerRef, isResizing, onResizeStart } = useSidebarResize<HTMLDivElement>({
    isOpen: rightSidebarOpen,
    width: renderedRightSidebarWidth,
    minWidth: RIGHT_SIDEBAR_MIN_WIDTH,
    maxWidth,
    deltaSign: onLeft ? 1 : -1,
    setWidth: setRightSidebarWidth
  })
  const topActivityStripRef = useMeasuredWidth(setTopActivityStripWidth)
  const resizeHandleRef = useRef<HTMLDivElement | null>(null)
  const gutterHoverOwnerRef = useRef<HTMLElement | null>(null)
  const onResizeStartRef = useRef(onResizeStart)
  useLayoutEffect(() => {
    onResizeStartRef.current = onResizeStart
  })
  const gutterResize = useMemo(
    () => ({
      side,
      startResize: (event: React.MouseEvent) => onResizeStartRef.current(event),
      containerRef,
      handleRef: resizeHandleRef,
      hoverOwnerRef: gutterHoverOwnerRef
    }),
    [containerRef, side]
  )
  const projectHeader = islands && vertical && effectiveTab === 'explorer' && !creatingWorktree
  const closeButton = rightSidebarOpen ? (
    <RightSidebarToggle side={side} minimize={projectHeader} />
  ) : null
  const panelContent = rightSidebarOpen ? (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden scrollbar-sleek-parent">
      {creatingWorktree ? (
        <div className="flex flex-1 items-center justify-center px-4 text-center text-[11px] text-muted-foreground">
          {t(
            'auto.components.right.sidebar.index.creatingWorkspace',
            'Available when the workspace is ready'
          )}
        </div>
      ) : (
        <RightSidebarGutterResizeProvider value={gutterResize}>
          <RightSidebarPanelContent
            effectiveTab={effectiveTab}
            explorerCloseButton={projectHeader ? closeButton : null}
            rightSidebarOpen={rightSidebarOpen}
            focusVaultSearch={focusVaultSearch}
            onVaultSearchFocusHandled={() => setFocusVaultSearch(false)}
          />
        </RightSidebarGutterResizeProvider>
      )}
    </div>
  ) : null
  const topActivityLayout = useMemo(
    () =>
      getTopActivityBarLayout(
        visibleItems,
        topActivityStripWidth,
        effectiveTab,
        hasDesktopWindowChrome && !onLeft
          ? RIGHT_SIDEBAR_WINDOWS_TOP_ACTIVITY_STRIP_PADDING
          : RIGHT_SIDEBAR_TOP_ACTIVITY_STRIP_PADDING,
        measureTabTitle,
        Boolean(hiddenActiveItem)
      ),
    [
      visibleItems,
      topActivityStripWidth,
      effectiveTab,
      hasDesktopWindowChrome,
      onLeft,
      hiddenActiveItem
    ]
  )
  const handleMoveItem = (tab: typeof effectiveTab, targetSide: ActivityBarSide): void =>
    setSide(tab, targetSide, { isBotSurface })
  const panelHeaderProps = {
    hasDesktopWindowChrome: hasDesktopWindowChrome && !onLeft,
    atWindowEdge: !islands && !onLeft,
    topActivityStripRef,
    topActivityLayout,
    effectiveTab,
    onSelectTab: selectActivityTab,
    checksStatus,
    closeButton,
    activityBarPosition,
    onChangeActivityBarPosition: setActivityBarPosition,
    arrangementItems: orderedItems,
    hiddenActiveItem,
    isBotPage
  }
  const renderRail = (
    railSide: ActivityBarSide,
    dock: HTMLElement | null,
    inAppRail = false
  ): React.ReactPortal | null =>
    vertical && dock
      ? createPortal(
          <RightSidebarSideActivityBar
            side={railSide}
            panelToolsRef={railSide === side ? panelToolsRef : undefined}
            items={railSide === 'left' ? leftItems : rightItems}
            allItems={orderedItems}
            effectiveTab={rightSidebarOpen ? effectiveTab : null}
            hiddenActiveItem={rightSidebarOpen && side === railSide ? hiddenActiveItem : undefined}
            isBotPage={isBotPage}
            checksStatus={checksStatus}
            inAppRail={inAppRail}
            dockedBots={railSide === 'left' ? dockedLeftBots : undefined}
            onSelect={selectActivityTab}
            onUseTop={() => setActivityBarPosition('top')}
            onMoveItem={handleMoveItem}
          />,
          dock
        )
      : null
  const panel = (
    <div
      ref={containerRef}
      data-tools-sidebar={side}
      hidden={onLeft && !rightSidebarOpen}
      inert={!rightSidebarOpen}
      className={cn(
        'relative flex-shrink-0 flex flex-row',
        rightSidebarOpen ? 'overflow-visible' : 'overflow-hidden'
      )}
    >
      <div
        data-workbench-tools=""
        className="flex flex-col flex-1 min-w-0 bg-sidebar overflow-hidden"
        style={
          islands
            ? undefined
            : {
                [onLeft ? 'borderRight' : 'borderLeft']: rightSidebarOpen
                  ? '1px solid var(--sidebar-border)'
                  : 'none'
              }
        }
      >
        {!projectHeader && (
          <RightSidebarPanelHeader
            islands={islands}
            onLeft={onLeft}
            topActivityProps={panelHeaderProps}
          />
        )}
        {panelContent}
        {rightSidebarOpen ? (
          <div
            ref={resizeHandleRef}
            className={cn(
              'panel-drag-handle is-vertical absolute top-0 z-20 h-full w-1 cursor-col-resize',
              onLeft ? 'right-0 is-edge-right' : 'left-0 is-edge-left',
              isResizing && 'is-dragging'
            )}
            onMouseDown={onResizeStart}
          >
            <PanelDragHandleBand />
          </div>
        ) : null}
      </div>
    </div>
  )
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
      {createPortal(panel, panelHost)}
      {renderRail('left', leftDock)}
      {renderRail('right', rightInAppRail ? rightRailDock : rightDock, rightInAppRail)}
      {vertical ? <SideActivityDragOverlay items={visibleItems} /> : null}
    </RightSidebarRailDndHost>
  )
}
export default React.memo(RightSidebarInner)
