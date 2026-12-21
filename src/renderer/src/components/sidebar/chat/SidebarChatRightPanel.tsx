import React from 'react'
import { useAppStore } from '@/store/index'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import {
  SIDEBAR_CHAT_DEFAULT_WIDTH,
  SIDEBAR_CHAT_MAX_WIDTH,
  SIDEBAR_CHAT_MIN_WIDTH
} from '@/app-shell/sidebar-chat-dock'
import { setSidebarLiveWidth } from '../chrome/sidebar-live-width'
import { PanelDragHandleBand } from '@/components/pane-resize/PaneSplitResizeHandle'
import { SidebarChatPanel } from './SidebarChatPanel'
import { cn } from '@/lib/class-names'

export function SidebarChatRightPanel({ isVisible }: { isVisible: boolean }): React.JSX.Element {
  const sidebarChatWidth = useAppStore((state) => state.sidebarChatWidth)
  const setSidebarChatWidth = useAppStore((state) => state.setSidebarChatWidth)
  const { containerRef, isResizing, onResizeStart } = useSidebarResize<HTMLDivElement>({
    isOpen: isVisible,
    width: sidebarChatWidth || SIDEBAR_CHAT_DEFAULT_WIDTH,
    minWidth: SIDEBAR_CHAT_MIN_WIDTH,
    maxWidth: SIDEBAR_CHAT_MAX_WIDTH,
    deltaSign: -1,
    setWidth: setSidebarChatWidth,
    onDraftWidthChange: setSidebarLiveWidth
  })

  return (
    <div
      ref={containerRef}
      data-sidebar-chat-right-panel=""
      className="relative flex min-h-0 shrink-0 flex-row border-l border-worktree-sidebar-border bg-worktree-sidebar"
      hidden={!isVisible}
      inert={!isVisible}
    >
      <SidebarChatPanel isVisible={isVisible} />
      <div
        className={cn(
          'group absolute top-0 left-0 z-20 h-full w-[9px] cursor-col-resize',
          isResizing && 'bg-ring/10'
        )}
        onMouseDown={onResizeStart}
      >
        <div
          className={cn(
            'pointer-events-none absolute top-0 left-0 h-full w-px transition-colors group-hover:bg-ring/50 group-active:bg-ring',
            isResizing && 'bg-ring'
          )}
        >
          <PanelDragHandleBand />
        </div>
      </div>
    </div>
  )
}
