import React, { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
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
import { StartupWorktreeRefreshStatus } from './worktree-list/listing/StartupWorktreeRefreshStatus'
import type { VirtualizedScrollAnchor } from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'

const WorktreeList = lazy(() => import('./worktree-list/listing/WorktreeList'))
const WorktreeCardsUpdateNotice = lazy(() =>
  import('./workspace-card/template/WorktreeCardsUpdateNotice').then((module) => ({
    default: module.WorktreeCardsUpdateNotice
  }))
)
const WorktreeCardsIntroNotice = lazy(() =>
  import('./workspace-card/template/WorktreeCardsIntroNotice').then((module) => ({
    default: module.WorktreeCardsIntroNotice
  }))
)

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
                <Suspense fallback={null}>
                  <WorktreeCardsUpdateNotice />
                  <WorktreeCardsIntroNotice />
                </Suspense>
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
              <Suspense fallback={<div className="min-h-0 flex-1" />}>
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
              </Suspense>
            )}
          </SidebarProjectsListSlot>
          {projectsCollapsed ? null : <WslMovedProjectsSection />}
          {projectsCollapsed ? null : <HiddenProjectsSection />}
        </>
      )}
    </React.Fragment>
  )
}
