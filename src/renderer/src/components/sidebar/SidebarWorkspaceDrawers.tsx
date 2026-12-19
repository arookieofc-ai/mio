import React from 'react'
import WorkspaceKanbanDrawer from './workspace-board/surface/WorkspaceKanbanDrawer'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'

const AgentDashboardSidebarHost = lazyWithRetry(
  () => import('../dashboard/sidebar/AgentDashboardSidebarHost')
)

type SidebarWorkspaceDrawersProps = {
  leftSidebarStyle?: React.CSSProperties
  sidebarOpen: boolean
  statusBarVisible: boolean
  workspaceBoardRenderedOpen: boolean
  workspaceBoardDragPreviewOpen: boolean
  workspaceBoardMenuOpen: boolean
  onWorkspaceBoardOpenChange: (open: boolean) => void
  onWorkspaceBoardMenuOpenChange: (open: boolean) => void
  showAgentDashboard: boolean
  showWorkspaceControls: boolean
  workspaceBoardOpen: boolean
  closeWorkspaceBoard: () => void
}

export function SidebarWorkspaceDrawers({
  leftSidebarStyle,
  sidebarOpen,
  statusBarVisible,
  workspaceBoardRenderedOpen,
  workspaceBoardDragPreviewOpen,
  workspaceBoardMenuOpen,
  onWorkspaceBoardOpenChange,
  onWorkspaceBoardMenuOpenChange,
  showAgentDashboard,
  showWorkspaceControls,
  workspaceBoardOpen,
  closeWorkspaceBoard
}: SidebarWorkspaceDrawersProps): React.JSX.Element {
  return (
    <>
      {sidebarOpen ? (
        <WorkspaceKanbanDrawer
          leftSidebarStyle={leftSidebarStyle}
          open={workspaceBoardRenderedOpen}
          statusBarVisible={statusBarVisible}
          dragPreview={workspaceBoardDragPreviewOpen}
          preserveOpenForMenu={workspaceBoardMenuOpen}
          onOpenChange={onWorkspaceBoardOpenChange}
          onMenuOpenChange={onWorkspaceBoardMenuOpenChange}
        />
      ) : null}
      {showAgentDashboard ? (
        <React.Suspense fallback={null}>
          <AgentDashboardSidebarHost
            sidebarOpen={showWorkspaceControls}
            workspaceBoardOpen={workspaceBoardOpen}
            closeWorkspaceBoard={closeWorkspaceBoard}
            leftSidebarStyle={leftSidebarStyle}
            statusBarVisible={statusBarVisible}
          />
        </React.Suspense>
      ) : null}
    </>
  )
}
