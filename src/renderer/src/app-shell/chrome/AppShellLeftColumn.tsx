import type React from 'react'
import type { AppChromeLayout } from './use-app-chrome-layout'

type LeftColumnLayout = Pick<
  AppChromeLayout,
  | 'appRailVisible'
  | 'showSidebar'
  | 'sidebarOpen'
  | 'workspaceListOpen'
  | 'leftToolsPanelOpen'
  | 'listHiddenByRailPage'
  | 'leftTitlebarChromeLayout'
>

/** Keep the workspace list in one slot so view and rail changes preserve focus and drafts. */
export function AppShellLeftColumn({
  layout,
  list
}: {
  layout: LeftColumnLayout
  list: React.ReactNode
}): React.JSX.Element | null {
  const railOn = layout.appRailVisible
  const workspaceListOpen = layout.showSidebar && layout.workspaceListOpen
  const { shouldMount } = layout.leftTitlebarChromeLayout
  return railOn || layout.showSidebar ? (
    // Remove the collapsed header from flex layout so panes reclaim the left edge.
    <div
      key="left-column"
      // Rail pages' ⌘F treats focus in the workspace column as page focus.
      data-app-left-column=""
      className="relative flex min-h-0 shrink-0 flex-row-reverse"
    >
      {shouldMount ? <div aria-hidden className="titlebar absolute inset-x-0 top-0" /> : null}
      {layout.showSidebar ? (
        // Keep a shrinkable flex viewport below the fixed header so the sidebar can scroll.
        <div
          key="worktree-list"
          data-left-column-list={railOn ? '' : undefined}
          className={`flex min-h-0 shrink-0${
            workspaceListOpen && !layout.leftToolsPanelOpen
              ? shouldMount
                ? ' mt-(--app-header-height)'
                : ''
              : layout.leftToolsPanelOpen ||
                  layout.listHiddenByRailPage ||
                  layout.workspaceListOpen === false
                ? ' w-0 overflow-hidden'
                : ' w-0'
          }`}
          inert={layout.leftToolsPanelOpen || undefined}
          aria-hidden={layout.leftToolsPanelOpen || undefined}
        >
          {list}
        </div>
      ) : null}
    </div>
  ) : null
}
