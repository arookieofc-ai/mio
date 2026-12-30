import React from 'react'
import {
  SidebarActivity,
  SidebarSessions,
  type useSidebarActivityState
} from './SidebarSessionViews'
import type { UISlice } from '@/store/slices/ui/ui-slice-contract'
import { LocalGitToolchainScanBanner } from '../repo/toolchain/LocalGitToolchainScanBanner'
import { SeveredTerminalDaemonBanner } from '../maintenance/terminal-daemon/SeveredTerminalDaemonBanner'
import { StalledTerminalDaemonBanner } from '../maintenance/terminal-daemon/StalledTerminalDaemonBanner'
import { SidebarProjectsListSlot } from './SidebarBotsSplit'
import HiddenProjectsSection from './hidden-projects/HiddenProjectsSection'
import WslMovedProjectsSection from '../wsl-move/WslMovedProjectsSection'
import WorktreeList from './worktree-list/listing/WorktreeList'
import { StartupWorktreeRefreshStatus } from './worktree-list/listing/StartupWorktreeRefreshStatus'
import { WorktreeCardsIntroNotice } from './workspace-card/template/WorktreeCardsIntroNotice'
import { WorktreeCardsUpdateNotice } from './workspace-card/template/WorktreeCardsUpdateNotice'
import type { VirtualizedScrollAnchor } from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'

type ProjectsBodyProps = {
  header: React.ReactNode
  projectsHidden: boolean
  projectsCollapsed: boolean
  botsShown: boolean
  threadsShown: boolean
  sidebarBody: UISlice['sidebarBody']
  activityState: ReturnType<typeof useSidebarActivityState>
  showAgentDashboard: boolean
  optionsTarget: HTMLDivElement | null
  badgeTarget: HTMLSpanElement | null
  closeWorkspaceBoard: () => void
  projectsCollapseTarget: HTMLDivElement | null
  workspaceBoardOpen: boolean
  previewWorkspaceBoardFromDrag: () => void
  solidifyWorkspaceBoardFromDrag: () => void
  cancelWorkspaceBoardDragPreview: () => void
  worktreeScrollOffsetRef: React.MutableRefObject<number>
  worktreeScrollAnchorRef: React.MutableRefObject<VirtualizedScrollAnchor>
  projectSessionQuery: string
  setProjectSessionQuery: (v: string) => void
}

export function SidebarProjectsBody(props: ProjectsBodyProps): React.JSX.Element {
  const {
    header,
    projectsHidden,
    projectsCollapsed,
    botsShown,
    threadsShown,
    sidebarBody,
    activityState,
    showAgentDashboard,
    optionsTarget,
    badgeTarget,
    closeWorkspaceBoard,
    projectsCollapseTarget,
    workspaceBoardOpen,
    previewWorkspaceBoardFromDrag,
    solidifyWorkspaceBoardFromDrag,
    cancelWorkspaceBoardDragPreview,
    worktreeScrollOffsetRef,
    worktreeScrollAnchorRef,
    projectSessionQuery,
    setProjectSessionQuery
  } = props
  const projectsShowSessions = sidebarBody === 'sessions' || sidebarBody === 'history'
  return (
    <React.Fragment key="projects">
      {!projectsHidden && header}
      <SeveredTerminalDaemonBanner />
      <StalledTerminalDaemonBanner />
      <SidebarActivity
        {...activityState}
        active={sidebarBody === 'agents'}
        showDashboard={showAgentDashboard}
        optionsTarget={optionsTarget}
        badgeTarget={badgeTarget}
      />
      {sidebarBody !== 'agents' && (
        <>
          {projectsCollapsed ? null : (
            <>
              <LocalGitToolchainScanBanner />
              <StartupWorktreeRefreshStatus />
              {projectsShowSessions ? null : (
                <>
                  <WorktreeCardsUpdateNotice />
                  <WorktreeCardsIntroNotice />
                </>
              )}
            </>
          )}
          <SidebarProjectsListSlot
            botsShown={botsShown || threadsShown}
            collapsed={projectsCollapsed}
          >
            {projectsShowSessions ? (
              <SidebarSessions
                view={sidebarBody}
                query={projectSessionQuery}
                setQuery={setProjectSessionQuery}
                onOpenSession={closeWorkspaceBoard}
              />
            ) : (
              <WorktreeList
                scrollOffsetRef={worktreeScrollOffsetRef}
                scrollAnchorRef={worktreeScrollAnchorRef}
                workspaceBoardOpen={workspaceBoardOpen}
                onWorktreeCardClick={closeWorkspaceBoard}
                onWorkspaceBoardDragPreviewStart={previewWorkspaceBoardFromDrag}
                onWorkspaceBoardDragPreviewCommit={solidifyWorkspaceBoardFromDrag}
                onWorkspaceBoardDragPreviewCancel={cancelWorkspaceBoardDragPreview}
                projectsCollapseTarget={projectsCollapseTarget}
              />
            )}
          </SidebarProjectsListSlot>
          {projectsCollapsed ? null : <WslMovedProjectsSection />}
          {projectsCollapsed ? null : <HiddenProjectsSection />}
        </>
      )}
    </React.Fragment>
  )
}
