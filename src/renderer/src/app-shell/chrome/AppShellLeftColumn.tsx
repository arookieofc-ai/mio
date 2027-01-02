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
  return railOn || layout.showSidebar ? (
    <div
      key="left-column"
      // Rail pages' ⌘F treats focus in the workspace column as page focus.
      data-app-left-column=""
      className="relative flex min-h-0 shrink-0 flex-row-reverse"
    >
      {layout.showSidebar ? (
        <div
          key="worktree-list"
          data-left-column-list={railOn ? '' : undefined}
          className={`flex min-h-0 shrink-0${
            workspaceListOpen && !layout.leftToolsPanelOpen
              ? ''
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
