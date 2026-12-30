import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  ActiveRightSidebarTab,
  ActivityBarSide
} from '../../../../shared/ui-chrome/ui-chrome-types'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { ActivityBarItem } from './activity-bar/activity-bar-buttons'
import { RightSidebarToggle } from '@/app-shell/chrome/RightSidebarToggle'
import { cn } from '@/lib/class-names'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { SIDEBAR_CHAT_MAX_WIDTH, SIDEBAR_CHAT_MIN_WIDTH } from '@/app-shell/sidebar-chat-dock'
import { RightSidebarPanelContent } from './right-sidebar-panel-content'
import { PanelDragHandleBand } from '../pane-resize/PaneSplitResizeHandle'
import { RightSidebarGutterResizeProvider } from './layout/right-sidebar-gutter-resize'
import { RightSidebarPanelHeader } from './layout/RightSidebarPanelHeader'
import { RIGHT_SIDEBAR_MIN_WIDTH } from './layout/right-sidebar-width'

type RightSidebarPanelHeaderActivityProps = React.ComponentProps<
  typeof RightSidebarPanelHeader
>['topActivityProps']

export function RightSidebarPanelSurface({
  chatPanelRef,
  side,
  open,
  effectiveTab,
  panelDock,
  islands,
  projectHeader,
  creatingWorktree,
  rightSidebarWidth,
  maxWidth,
  setRightSidebarWidth,
  topActivityProps,
  checksItem,
  onToggle
}: {
  chatPanelRef?: React.Ref<HTMLDivElement>
  side: ActivityBarSide
  open: boolean
  effectiveTab: ActiveRightSidebarTab
  panelDock: HTMLElement | null
  islands: boolean
  projectHeader: boolean
  creatingWorktree: boolean
  rightSidebarWidth: number
  maxWidth: number
  setRightSidebarWidth: (width: number) => void
  topActivityProps: RightSidebarPanelHeaderActivityProps
  checksItem?: ActivityBarItem
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [panelHost] = useState(() => {
    const host = document.createElement('div')
    host.className = 'flex min-h-0 shrink-0'
    return host
  })
  useLayoutEffect(() => {
    if (!panelDock) {
      return
    }
    panelDock.appendChild(panelHost)
    return () => panelHost.remove()
  }, [panelDock, panelHost])

  const agentTasks = effectiveTab === 'agent-tasks' && !creatingWorktree
  const chatWidth = useAppStore((state) => state.sidebarChatWidth)
  const setChatWidth = useAppStore((state) => state.setSidebarChatWidth)
  const { containerRef, isResizing, onResizeStart } = useSidebarResize<HTMLDivElement>({
    isOpen: open,
    width: agentTasks ? Math.min(chatWidth, maxWidth) : rightSidebarWidth,
    minWidth: agentTasks ? Math.min(SIDEBAR_CHAT_MIN_WIDTH, maxWidth) : RIGHT_SIDEBAR_MIN_WIDTH,
    maxWidth: agentTasks ? Math.min(SIDEBAR_CHAT_MAX_WIDTH, maxWidth) : maxWidth,
    deltaSign: side === 'left' ? 1 : -1,
    setWidth: agentTasks ? setChatWidth : setRightSidebarWidth
  })
  const resizeHandleRef = useRef<HTMLDivElement | null>(null)
  const gutterHoverOwnerRef = useRef<HTMLElement | null>(null)
  const onResizeStartRef = useRef(onResizeStart)
  useLayoutEffect(() => {
    onResizeStartRef.current = onResizeStart
  }, [onResizeStart])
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
  const closeButton = open ? (
    <RightSidebarToggle side={side} minimize={projectHeader} onToggle={onToggle} />
  ) : null
  const panelContent = open ? (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden scrollbar-sleek-parent">
      {agentTasks ? (
        <div ref={chatPanelRef} className="flex min-h-0 flex-1 flex-col" />
      ) : creatingWorktree ? (
        <div className="flex flex-1 items-center justify-center px-4 text-center text-[11px] text-muted-foreground">
          {t(
            'auto.components.right.sidebar.index.creatingWorkspace',
            'Available when the workspace is ready'
          )}
        </div>
      ) : (
        <RightSidebarGutterResizeProvider value={gutterResize}>
          {topActivityProps.effectiveTab === 'source-control' && checksItem ? (
            <div className="shrink-0 border-b border-sidebar-border p-2">
              <SegmentedControl
                ariaLabel={t('auto.components.workspace.cleanup.candidateRow.gitLabel', 'Git')}
                layout="grid"
                size="xs"
                value={effectiveTab}
                onValueChange={(tab) => {
                  if (tab !== effectiveTab) {
                    topActivityProps.onSelectTab(tab, false)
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
            effectiveTab={effectiveTab}
            explorerCloseButton={projectHeader ? closeButton : null}
            rightSidebarOpen={open}
          />
        </RightSidebarGutterResizeProvider>
      )}
    </div>
  ) : null
  const panel = (
    <div
      ref={containerRef}
      data-tools-sidebar={side}
      hidden={!open}
      inert={!open}
      className={cn(
        'relative flex-shrink-0 flex flex-row',
        open ? 'overflow-visible' : 'overflow-hidden'
      )}
    >
      <div
        data-workbench-tools=""
        className="flex flex-col flex-1 min-w-0 bg-sidebar overflow-hidden"
        style={
          islands
            ? undefined
            : {
                [side === 'left' ? 'borderRight' : 'borderLeft']: open
                  ? '1px solid var(--sidebar-border)'
                  : 'none'
              }
        }
      >
        {!projectHeader && (!agentTasks || topActivityProps.activityBarPosition === 'top') && (
          <RightSidebarPanelHeader
            islands={islands}
            onLeft={side === 'left'}
            topActivityProps={{
              ...topActivityProps,
              closeButton,
              onSelectTab: (tab, keyboard) =>
                topActivityProps.onSelectTab(
                  tab === topActivityProps.effectiveTab ? effectiveTab : tab,
                  keyboard
                )
            }}
          />
        )}
        {panelContent}
        {open ? (
          <div
            ref={resizeHandleRef}
            className={cn(
              'panel-drag-handle is-vertical absolute top-0 z-20 h-full w-1 cursor-col-resize',
              side === 'left' ? 'right-0 is-edge-right' : 'left-0 is-edge-left',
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
  // The resize hook needs its container on first layout, before the shell supplies the dock.
  return createPortal(panel, panelHost)
}
