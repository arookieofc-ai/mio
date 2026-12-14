import React from 'react'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { isWorkspaceBoardKeepOpenTarget } from './use-workspace-kanban-outside-dismiss'
import {
  STATUS_BAR_RESERVE_HEIGHT,
  WORKSPACE_TOP_CHROME_HEIGHT
} from '../../../../app-shell/chrome/workspace-chrome-metrics'
import { WORKSPACE_SIDEBAR_SIDE } from '@/app-shell/workspace-docking'
import { resolveSidebarDrawerInset } from '../../chrome/sidebar-drawer-inset'
import { useAppStore } from '@/store/index'
import { selectAppRailWidth } from '@/components/app-rail/app-rail-layout'
import { trackWorkspaceBoardBounds, workspaceBoardSheetWidth } from './workspace-board-sheet-bounds'

export type WorkspaceKanbanViewState = {
  boardRef: React.RefObject<HTMLDivElement | null>
  dragPreview: boolean
  leftSidebarStyle?: React.CSSProperties
  onOpenChange: (open: boolean) => void
  open: boolean
  preserveOpenForMenu: boolean
  sidebarOpen: boolean
  sidebarWidth: number
  statusBarVisible: boolean
}

type WorkspaceKanbanSheetProps = WorkspaceKanbanViewState & {
  children: React.ReactNode
}

export default function WorkspaceKanbanSheet({
  boardRef,
  children,
  dragPreview,
  leftSidebarStyle,
  onOpenChange,
  open,
  preserveOpenForMenu,
  sidebarOpen,
  sidebarWidth,
  statusBarVisible
}: WorkspaceKanbanSheetProps): React.JSX.Element {
  const railWidth = useAppStore(selectAppRailWidth)
  const side = WORKSPACE_SIDEBAR_SIDE
  const inset = resolveSidebarDrawerInset({
    sidebarOpen,
    sidebarWidth,
    railWidth
  })
  const drawerBottom = `${statusBarVisible ? STATUS_BAR_RESERVE_HEIGHT : 0}px`
  const keepOpenForOutsideEvent = (event: {
    preventDefault: () => void
    detail: { originalEvent: Event }
  }): void => {
    const originalEvent = event.detail.originalEvent
    const target = originalEvent.target
    if (preserveOpenForMenu || isWorkspaceBoardKeepOpenTarget(target)) {
      event.preventDefault()
      return
    }
    const sheet = boardRef.current
      ?.closest<HTMLElement>('[data-slot="sheet-content"]')
      ?.getBoundingClientRect()
    const pointerX =
      'clientX' in originalEvent && typeof originalEvent.clientX === 'number'
        ? originalEvent.clientX
        : null
    if (sheet && pointerX !== null && pointerX > sheet.right) {
      event.preventDefault()
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          onOpenChange(true)
        }
      }}
      modal={false}
    >
      <SheetContent
        side={side}
        data-drawer-side={side}
        showCloseButton={false}
        ref={trackWorkspaceBoardBounds}
        className="workspace-kanban-sheet-content bg-worktree-sidebar p-0 sm:max-w-none"
        overlayStyle={{
          top: WORKSPACE_TOP_CHROME_HEIGHT,
          bottom: drawerBottom,
          [side]: inset,
          pointerEvents: 'none'
        }}
        style={{
          ...leftSidebarStyle,
          [side]: inset,
          top: WORKSPACE_TOP_CHROME_HEIGHT,
          bottom: drawerBottom,
          height: 'auto',
          width: workspaceBoardSheetWidth(inset)
        }}
        data-contextual-tour-target="workspace-board-surface"
        data-workspace-board-sheet=""
        data-workspace-board-drag-preview={dragPreview ? 'true' : undefined}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={keepOpenForOutsideEvent}
        onInteractOutside={keepOpenForOutsideEvent}
      >
        {children}
      </SheetContent>
    </Sheet>
  )
}
