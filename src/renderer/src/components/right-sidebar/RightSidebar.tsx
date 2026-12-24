import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ActivityBarSide } from '../../../../shared/ui-chrome/ui-chrome-types'
import { activityBarItemId } from '@/app-shell/workspace-docking'
import { SegmentedControl } from '@/components/ui/segmented-control'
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
  computeMaxRightSidebarPanelWidth,
  RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH as ACTIVITY_BAR_SIDE_WIDTH
} from './layout/right-sidebar-width'
import { APP_RAIL_WIDTH } from '@/components/app-rail/app-rail-layout'
import { RightSidebarRailDndHost } from '@/app-shell/WorkspaceRailDndContext'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { RightSidebarPanelContent } from './right-sidebar-panel-content'
import { useMeasuredWidth } from './layout/right-sidebar-measured-width'
import { PanelDragHandleBand } from '../pane-resize/PaneSplitResizeHandle'
import { RightSidebarGutterResizeProvider } from './layout/right-sidebar-gutter-resize'
import {
  isPairedWebClientWindow,
  shouldRenderDesktopWindowChrome
} from '@/app-shell/chrome/desktop-window-chrome'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { RightSidebarTopActivityBar } from './activity-bar/right-sidebar-top-activity-bar'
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
  rightDock,
  rightRailDock
}: {
  defaultSide: ActivityBarSide
  leftDock: HTMLElement | null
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
  const hasDesktopWindowChrome = shouldRenderDesktopWindowChrome({
    platform: getRendererAppPlatform(),
    isWebClient: isPairedWebClientWindow()
  })
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const userRightSidebarWidth = useAppStore((s) => s.rightSidebarWidth)
  // `mio plugin shot --width` sizes the panel for one capture without touching the saved width.
  const captureWidth = usePluginViewCaptureStore((s) => s.panelWidth)
  const rightSidebarWidth = captureWidth ?? userRightSidebarWidth
  const setRightSidebarWidth = useAppStore((s) => s.setRightSidebarWidth)
  // Creation keeps the prior worktree active until handoff, so its panels would show that worktree.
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
  const { effectiveTab: activePanel, selectActivityTab } = useRightSidebarTabRouting({
    visibleItems: availableItems,
    activeFolderWorkspaceKey,
    pluginSystemEnabled,
    pluginFetchStatus,
    installedPluginTabKeys,
    isBotPage,
    toggleActiveTool: vertical
  })

  const effectiveTab = activityBarItemId(activePanel)
  const checksItem = availableItems.find((item) => item.id === 'checks' || item.id === 'pr-checks')
  const selectTool: typeof selectActivityTab = (tab, fromKeyboard) => {
    selectActivityTab(tab === effectiveTab ? activePanel : tab, fromKeyboard)
  }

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
    // Keep the panel's portal target stable when the user moves it to the other side.
    panelDock.appendChild(panelHost)
    return () => panelHost.remove()
  }, [panelDock, panelHost])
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
  const hiddenActiveItem = orderedItems.find(
    (item) => item.id === effectiveTab && hidden.includes(item.id) && item.pluginKey
  )
  useEffect(() => cancelActivityBarFocusHandoff, [])

  // Move an older profile's open history panel to Sessions once, retaining its saved scope.
  useLayoutEffect(() => {
    if (rightSidebarOpen && activePanel === 'vault') {
      const state = useAppStore.getState()
      state.setRightSidebarTab('explorer')
      state.setRightSidebarOpen(false)
      state.showSessionHistory()
    }
  }, [rightSidebarOpen, activePanel])

  const rightInAppRail = rightRailDock !== undefined
  const leftItems = visibleItems.filter(
    (item) => activityBarSideFor(item.id, sideById, defaultSide, isBotSurface) === 'left'
  )
  const rightItems = visibleItems.filter(
    (item) => activityBarSideFor(item.id, sideById, defaultSide, isBotSurface) === 'right'
  )
  const activityBarSideWidth = vertical
    ? Number(
        leftItems.length > 0 ||
          dockedLeftBots !== undefined ||
          (hiddenActiveItem !== undefined && onLeft)
      ) *
        ACTIVITY_BAR_SIDE_WIDTH +
      (rightInAppRail
        ? APP_RAIL_WIDTH
        : Number(rightItems.length > 0 || (hiddenActiveItem !== undefined && !onLeft)) *
          ACTIVITY_BAR_SIDE_WIDTH)
    : 0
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
  // Stable, so the panels below never re-render for the resize callback's width-dependent identity.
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

  const activeToolTitle = orderedItems.find((item) => item.id === effectiveTab)?.title ?? ''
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
        // Keep panels mounted across worktree switches; remounts caused Windows IPC storms and multi-second freezes.
        <RightSidebarGutterResizeProvider value={gutterResize}>
          {effectiveTab === 'source-control' && checksItem ? (
            <div className="shrink-0 border-b border-sidebar-border p-2">
              <SegmentedControl
                ariaLabel={activeToolTitle}
                layout="grid"
                size="xs"
                value={activePanel}
                onValueChange={(tab) => {
                  if (tab !== activePanel) {
                    selectActivityTab(tab, false)
                  }
                }}
                options={[
                  {
                    value: 'source-control',
                    label: t('auto.components.editor.EditorViewToggle.4837f3f578', 'Changes'),
                    title: t('auto.components.right.sidebar.index.0314901467', 'Source Control')
                  },
                  {
                    value: checksItem.id,
                    label: checksItem.title,
                    title: checksItem.shortcut || undefined
                  }
                ]}
              />
            </div>
          ) : null}
          <RightSidebarPanelContent
            effectiveTab={activePanel}
            rightSidebarOpen={rightSidebarOpen}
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
  const closeButton = rightSidebarOpen ? <RightSidebarToggle side={side} /> : null
  const renderRail = (
    railSide: ActivityBarSide,
    dock: HTMLElement | null,
    inAppRail = false
  ): React.ReactPortal | null =>
    vertical && dock
      ? createPortal(
          <RightSidebarSideActivityBar
            side={railSide}
            items={railSide === 'left' ? leftItems : rightItems}
            allItems={orderedItems}
            effectiveTab={rightSidebarOpen ? effectiveTab : null}
            hiddenActiveItem={rightSidebarOpen && side === railSide ? hiddenActiveItem : undefined}
            isBotPage={isBotPage}
            checksStatus={checksStatus}
            inAppRail={inAppRail}
            dockedBots={railSide === 'left' ? dockedLeftBots : undefined}
            onSelect={selectTool}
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
        // Allow the open resize handle to overflow; clip the closed panel.
        rightSidebarOpen ? 'overflow-visible' : 'overflow-hidden'
      )}
    >
      <div
        className="flex flex-col flex-1 min-w-0 bg-sidebar overflow-hidden"
        style={{
          [onLeft ? 'borderRight' : 'borderLeft']: rightSidebarOpen
            ? '1px solid var(--sidebar-border)'
            : 'none'
        }}
      >
        {activityBarPosition === 'top' ? (
          <RightSidebarTopActivityBar
            hasDesktopWindowChrome={hasDesktopWindowChrome && !onLeft}
            atWindowEdge={!onLeft}
            topActivityStripRef={topActivityStripRef}
            topActivityLayout={topActivityLayout}
            effectiveTab={effectiveTab}
            onSelectTab={selectTool}
            checksStatus={checksStatus}
            closeButton={closeButton}
            activityBarPosition={activityBarPosition}
            onChangeActivityBarPosition={setActivityBarPosition}
            arrangementItems={orderedItems}
            hiddenActiveItem={hiddenActiveItem}
            isBotPage={isBotPage}
          />
        ) : (
          /* The 40px activity bar absorbs part of the 138px window-control overlay; inset the header by the remaining 98px. */
          <div
            className={cn(
              'flex h-(--app-header-height) min-h-(--app-header-height) items-center border-b border-border px-3 right-sidebar-header-drag',
              !onLeft && 'right-sidebar-header-side-inset'
            )}
          >
            <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-foreground">
              {activeToolTitle}
            </span>
          </div>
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

const RightSidebar = React.memo(RightSidebarInner)
export default RightSidebar
