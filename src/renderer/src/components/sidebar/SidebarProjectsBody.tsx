import React from 'react'
import { ActivityThreadCollapseContext } from '@/components/activity/thread-list/activity-thread-collapse-context'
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
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import type {
  ActivityGroupBy,
  ThreadReadFilter
} from '../../../../shared/agent-status/presentation/agents-view-thread-filters'
import type { ActivityThreadCollapseState } from '@/components/activity/thread-list/activity-thread-collapse-context'
import type { VirtualizedScrollAnchor } from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'

const SidebarAgentsList = lazyWithRetry(() => import('../activity/sidebar/SidebarAgentsList'))

type ProjectsBodyProps = {
  header: React.ReactNode
  projectsHidden: boolean
  projectsCollapsed: boolean
  botsShown: boolean
  threadsShown: boolean
  sidebarBody: string
  projectsShowSessions: boolean
  agentsCollapseState: ActivityThreadCollapseState
  agentReadFilter: ThreadReadFilter
  setAgentReadFilter: (v: ThreadReadFilter) => void
  agentGroupBy: ActivityGroupBy
  setAgentGroupBy: (v: ActivityGroupBy) => void
  agentQuery: string
  setAgentQuery: (v: string) => void
  optionsTarget: HTMLDivElement | null
  badgeTarget: HTMLSpanElement | null
  scrollTopRef: React.RefObject<number>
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
    projectsShowSessions,
    agentsCollapseState,
    agentReadFilter,
    setAgentReadFilter,
    agentGroupBy,
    setAgentGroupBy,
    agentQuery,
    setAgentQuery,
    optionsTarget,
    badgeTarget,
    scrollTopRef,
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
  return (
    <React.Fragment key="projects">
      {!projectsHidden && header}
      <SeveredTerminalDaemonBanner />
      <StalledTerminalDaemonBanner />
      <React.Suspense
        fallback={sidebarBody === 'agents' ? <div className="min-h-0 flex-1" /> : null}
      >
        <ActivityThreadCollapseContext.Provider value={agentsCollapseState}>
          <SidebarAgentsList
            active={sidebarBody === 'agents'}
            readFilter={agentReadFilter}
            setReadFilter={setAgentReadFilter}
            groupBy={agentGroupBy}
            setGroupBy={setAgentGroupBy}
            query={agentQuery}
            setQuery={setAgentQuery}
            optionsTarget={optionsTarget}
            badgeTarget={badgeTarget}
            scrollTopRef={scrollTopRef}
          />
        </ActivityThreadCollapseContext.Provider>
      </React.Suspense>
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
              <React.Suspense fallback={<div className="min-h-0 flex-1" />}>
                <SidebarAgentsList
                  projectSessions
                  readFilter="all"
                  setReadFilter={setAgentReadFilter}
                  groupBy="project"
                  setGroupBy={setAgentGroupBy}
                  query={projectSessionQuery}
                  setQuery={setProjectSessionQuery}
                  onOpenSession={closeWorkspaceBoard}
                />
              </React.Suspense>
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
