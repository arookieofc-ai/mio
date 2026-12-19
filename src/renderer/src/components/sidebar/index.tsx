import React, { useEffect, useMemo, useState } from 'react'
import { toggleSetValue } from '../../../../shared/collections/toggle-set-value'
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type Modifier
} from '@dnd-kit/core'
import { useAppStore } from '@/store/index'
import { selectWorkspaceSidebarSide } from '@/app-shell/workspace-docking'
import { selectChatRailPanel } from '@/app-shell/sidebar-chat-dock'
import { SidebarChatPanel } from './chat/SidebarChatPanel'
import { TooltipProvider } from '@/components/ui/tooltip'
import SidebarHeader from './chrome/SidebarHeader'
import { WorkspaceListResizeHandle } from './chrome/WorkspaceListResizeHandle'
import { useSidebarPanelResize } from './chrome/use-sidebar-panel-resize'
import { SidebarWorkspaceDialogs } from './SidebarWorkspaceDialogs'
import SidebarNav from './chrome/SidebarNav'
import { SidebarWorkflowPanel } from './chrome/SidebarWorkflowPanel'
import { useSidebarWorkflowNavigation } from './chrome/use-sidebar-workflow-navigation'
import SetupScriptPromptCard from './setup-script-prompts/SetupScriptPromptCard'
import WorktreeList from './worktree-list/listing/WorktreeList'
import WslMovedProjectsSection from '../wsl-move/WslMovedProjectsSection'
import HiddenProjectsSection from './hidden-projects/HiddenProjectsSection'
import SidebarToolbar from './chrome/SidebarToolbar'
import WorkspaceKanbanDrawer from './workspace-board/surface/WorkspaceKanbanDrawer'
import type { VirtualizedScrollAnchor } from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import { cn } from '@/lib/class-names'
import { ActivityThreadCollapseContext } from '@/components/activity/thread-list/activity-thread-collapse-context'
import { useSidebarProjectDrop } from './project-admission/drop/useSidebarProjectDrop'
import { SidebarProjectDropOverlay } from './project-admission/drop/SidebarProjectDropOverlay'
import { useWorkspaceBoardPanel } from './workspace-board/surface/useWorkspaceBoardPanel'
import { useWorkspaceRevealBodyRedirect } from './worktree-list/navigation/use-workspace-reveal-body-redirect'
import { resolveLeftSidebarStyleVariables } from '@/app-shell/appearance/left-sidebar-appearance'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { LocalGitToolchainScanBanner } from '../repo/toolchain/LocalGitToolchainScanBanner'
import { SeveredTerminalDaemonBanner } from '../maintenance/terminal-daemon/SeveredTerminalDaemonBanner'
import { StalledTerminalDaemonBanner } from '../maintenance/terminal-daemon/StalledTerminalDaemonBanner'
import { SidebarBotsSplit, SidebarProjectsListSlot } from './SidebarBotsSplit'
import { SidebarContentViewport } from './SidebarContentViewport'
import { SidebarSectionDragOverlay } from './SidebarSectionDragOverlay'
import { PROJECTS_SECTION_GROUP_KEY } from '../../../../shared/sidebar-list/sections/group-keys'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { StartupWorktreeRefreshStatus } from './worktree-list/listing/StartupWorktreeRefreshStatus'
import { WorktreeCardsIntroNotice } from './workspace-card/template/WorktreeCardsIntroNotice'
import {
  selectAppRailVisible,
  selectBotsRailPanel,
  selectRailPageHidesWorkspaceList,
  selectWorkspaceListOpen,
  WORKSPACE_LIST_REGION_ID
} from '@/components/app-rail/app-rail-layout'
import { useRailPageListFocusRelease } from '@/components/app-rail/rail-page-list-focus-loss'
import { setWorkspaceListRegionPresent } from '@/components/app-rail/workspace-list-region-presence'
import { WorktreeCardsUpdateNotice } from './workspace-card/template/WorktreeCardsUpdateNotice'

// Load the shared Activity badge/list pipeline after the sidebar shell.
const SidebarAgentsList = lazyWithRetry(() => import('../activity/sidebar/SidebarAgentsList'))
const SidebarBotsSection = lazyWithRetry(() =>
  import('@/components/bots/SidebarBotsSection').then((module) => ({
    default: module.SidebarBotsSection
  }))
)

const AgentDashboardSidebarHost = lazyWithRetry(
  () => import('../dashboard/sidebar/AgentDashboardSidebarHost')
)

const sidebarSectionDragModifiers: Modifier[] = [
  ({ draggingNodeRect, scrollableAncestorRects: [viewport], transform }) => ({
    ...transform,
    x: 0,
    // Keep the preview within the sidebar viewport when the pointer leaves it.
    y:
      draggingNodeRect && viewport
        ? Math.max(
            viewport.top - draggingNodeRect.top,
            Math.min(transform.y, viewport.bottom - draggingNodeRect.bottom)
          )
        : transform.y
  })
]
type SidebarProps = {
  worktreeScrollOffsetRef: React.MutableRefObject<number>
  worktreeScrollAnchorRef: React.MutableRefObject<VirtualizedScrollAnchor>
}

function Sidebar({
  worktreeScrollOffsetRef,
  worktreeScrollAnchorRef
}: SidebarProps): React.JSX.Element {
  const side = useAppStore(selectWorkspaceSidebarSide)
  // Whether the list shows: collapsed on a rail page (rail on) while the saved choice stays.
  const sidebarOpen = useAppStore(selectWorkspaceListOpen)
  // Why the saved choice: a rail page only hides the rows (zero width, inert), so their drafts, open dialogs, sort
  // session and smart-sort latch survive the visit; only the user's own collapse unmounts them.
  const rowsMounted = useAppStore((s) => s.sidebarOpen)
  const hiddenByRailPage = useAppStore(selectRailPageHidesWorkspaceList)
  useRailPageListFocusRelease(hiddenByRailPage)
  const repos = useAppStore((s) => s.repos)
  const botsEnabled = useBotsEnabled()
  const appRailVisible = useAppStore(selectAppRailVisible)
  const workflowsSelected = useAppStore((s) => s.activeView === 'workbench')
  const botsPanelSelected = useAppStore(selectBotsRailPanel)
  const chatPanelSelected = useAppStore(selectChatRailPanel)
  const standaloneBots = appRailVisible && botsEnabled
  const workflowNav = useSidebarWorkflowNavigation()
  const showWorkspaceControls = sidebarOpen && !workflowsSelected && !chatPanelSelected
  const startupWorktreeRefreshCompleted = useAppStore((s) => s.startupWorktreeRefreshCompleted)
  const settings = useAppStore((s) => s.settings)
  const sidebarBody = useAppStore((s) => s.sidebarBody ?? 'sessions')
  const projectsShowSessions = sidebarBody === 'sessions'
  const [projectSessionQuery, setProjectSessionQuery] = useState('')
  const showAgentDashboard = settings?.experimentalAgentDashboardPopout === true
  const agentDashboardDrawerOpen = useAppStore((s) => s.agentDashboardDrawerOpen)
  const setAgentDashboardDrawerOpen = useAppStore((s) => s.setAgentDashboardDrawerOpen)
  const agentReadFilter = useAppStore((s) => s.agentsReadFilter)
  const setAgentReadFilter = useAppStore((s) => s.setAgentsReadFilter)
  const agentGroupBy = useAppStore((s) => s.agentsGroupBy)
  const setAgentGroupBy = useAppStore((s) => s.setAgentsGroupBy)
  const [agentQuery, setAgentQuery] = React.useState('')
  const [agentOptionsTarget, setAgentOptionsTarget] = React.useState<HTMLDivElement | null>(null)
  const [projectsCollapseTarget, setProjectsCollapseTarget] = React.useState<HTMLDivElement | null>(
    null
  )
  const [agentBadgeTarget, setAgentBadgeTarget] = React.useState<HTMLSpanElement | null>(null)
  const agentsScrollTopRef = React.useRef(0)
  // Retain collapse state and scroll geometry across Agents-list unmounts.
  const [agentsCollapsedGroupKeys, setAgentsCollapsedGroupKeys] = React.useState<
    ReadonlySet<string>
  >(() => new Set())
  const agentsCollapseState = useMemo(
    () => ({
      collapsedGroupKeys: agentsCollapsedGroupKeys,
      onToggleGroupCollapse: (groupKey: string) =>
        setAgentsCollapsedGroupKeys((prev) => {
          return toggleSetValue(prev, groupKey)
        })
    }),
    [agentsCollapsedGroupKeys]
  )
  const fetchAllWorktrees = useAppStore((s) => s.fetchAllWorktrees)
  const statusBarVisible = useAppStore((s) => s.statusBarVisible)
  const leftSidebarStyle = useMemo(() => resolveLeftSidebarStyleVariables(settings), [settings])
  const { dropOwnerRef, dropHandlers, affordance } = useSidebarProjectDrop()
  const {
    workspaceBoardOpen,
    workspaceBoardRenderedOpen,
    workspaceBoardDragPreviewOpen,
    workspaceBoardMenuOpen,
    toggleWorkspaceBoard,
    handleWorkspaceBoardOpenChange,
    setWorkspaceBoardMenuOpen,
    closeWorkspaceBoard,
    previewWorkspaceBoardFromDrag,
    solidifyWorkspaceBoardFromDrag,
    cancelWorkspaceBoardDragPreview
  } = useWorkspaceBoardPanel()

  const repoCount = repos.length
  const previousRepoCountRef = React.useRef(repoCount)
  useEffect(() => {
    const repoCountChanged = previousRepoCountRef.current !== repoCount
    previousRepoCountRef.current = repoCount
    // Why: App owns the initial all-host scan; partial startup catalogs must not trigger broad scans or stale-state purges.
    if (startupWorktreeRefreshCompleted && repoCountChanged && repoCount > 0) {
      void fetchAllWorktrees()
    }
  }, [repoCount, startupWorktreeRefreshCompleted, fetchAllWorktrees])

  useEffect(() => {
    if (!showWorkspaceControls && workspaceBoardRenderedOpen) {
      closeWorkspaceBoard()
    }
  }, [closeWorkspaceBoard, showWorkspaceControls, workspaceBoardRenderedOpen])

  useEffect(() => {
    if (!showAgentDashboard && agentDashboardDrawerOpen) {
      setAgentDashboardDrawerOpen(false)
    }
  }, [agentDashboardDrawerOpen, setAgentDashboardDrawerOpen, showAgentDashboard])

  const { containerRef, onResizeStart, isResizing } = useSidebarPanelResize({
    sidebarOpen,
    chatPanelSelected,
    side
  })

  const drawerCoversSeam =
    workspaceBoardRenderedOpen || (showAgentDashboard && agentDashboardDrawerOpen)

  const worktreeListHidden = sidebarBody !== 'workspaces' || botsPanelSelected
  useWorkspaceRevealBodyRedirect(showWorkspaceControls && worktreeListHidden, standaloneBots)
  const projectsFirst = useAppStore((s) => s.sidebarProjectsFirst)
  const setProjectsFirst = useAppStore((s) => s.setSidebarProjectsFirst)
  const sidebarSectionDragSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } })
  )
  const botsShown = sidebarBody !== 'agents' && botsEnabled && !standaloneBots
  // Projects folds only when Bots is shown, so turning bots off always brings the list back.
  const projectsCollapsed = useAppStore(
    (s) => botsShown && s.collapsedGroups.has(PROJECTS_SECTION_GROUP_KEY)
  )
  const sidebarRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node
      dropOwnerRef(showWorkspaceControls && !botsPanelSelected ? node : null)
      setWorkspaceListRegionPresent(node !== null)
    },
    [containerRef, dropOwnerRef, showWorkspaceControls, botsPanelSelected]
  )

  const botsSection = botsShown ? (
    <SidebarBotsSplit
      key="bots"
      projectsCollapsed={projectsCollapsed}
      projectsFirst={projectsFirst}
    >
      <React.Suspense fallback={null}>
        <SidebarBotsSection onOpenBot={closeWorkspaceBoard} reorderable />
      </React.Suspense>
    </SidebarBotsSplit>
  ) : null
  const projectsSection = (
    <React.Fragment key="projects">
      <SidebarHeader
        activityBadgeTarget={setAgentBadgeTarget}
        onWorkspaceBoardMenuOpenChange={setWorkspaceBoardMenuOpen}
        activityOptionsTarget={setAgentOptionsTarget}
        collapsible={botsShown}
        projectsCollapseTarget={setProjectsCollapseTarget}
      />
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
            optionsTarget={agentOptionsTarget}
            badgeTarget={agentBadgeTarget}
            scrollTopRef={agentsScrollTopRef}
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
          <SidebarProjectsListSlot botsShown={botsShown} collapsed={projectsCollapsed}>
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

  return (
    <TooltipProvider>
      {/* Why: the handle lives outside the clipped sidebar so its outer half isn't cut off. */}
      <div className="relative flex min-h-0 flex-shrink-0 scrollbar-sleek-parent">
        <div
          ref={sidebarRef}
          data-sidebar-content-shell=""
          data-workspace-panel-side={sidebarOpen ? side : undefined}
          id={WORKSPACE_LIST_REGION_ID}
          className={cn(
            'relative min-h-0 flex-shrink-0 bg-worktree-sidebar flex flex-col overflow-hidden',
            sidebarOpen &&
              (side === 'left'
                ? 'border-r border-worktree-sidebar-border'
                : 'border-l border-worktree-sidebar-border')
          )}
          style={leftSidebarStyle}
          // Hidden rows stay mounted but out of the tab order, pointer and accessibility tree.
          inert={hiddenByRailPage || undefined}
          aria-hidden={hiddenByRailPage || undefined}
          {...(botsPanelSelected || workflowsSelected || chatPanelSelected ? {} : dropHandlers)}
        >
          {rowsMounted && (
            <>
              <DndContext
                sensors={sidebarSectionDragSensors}
                modifiers={sidebarSectionDragModifiers}
                collisionDetection={pointerWithin}
                onDragEnd={({ active, over }) => {
                  if (botsShown && over && active.id !== over.id) {
                    setProjectsFirst(!projectsFirst)
                  }
                }}
              >
                <SidebarContentViewport
                  hidden={botsPanelSelected || workflowsSelected || chatPanelSelected}
                >
                  <SidebarNav
                    onOpenWorkflow={workflowNav.open}
                    workflowButtonRef={workflowNav.buttonRef}
                  />
                  {projectsFirst ? [projectsSection, botsSection] : [botsSection, projectsSection]}
                </SidebarContentViewport>
                {workflowsSelected && !chatPanelSelected ? (
                  <SidebarWorkflowPanel
                    onBack={appRailVisible ? undefined : workflowNav.back}
                    backRef={workflowNav.backRef}
                  />
                ) : null}
                {standaloneBots ? (
                  <React.Suspense fallback={null}>
                    <SidebarBotsSection
                      onOpenBot={closeWorkspaceBoard}
                      standalone
                      hidden={!botsPanelSelected || workflowsSelected || chatPanelSelected}
                    />
                  </React.Suspense>
                ) : null}
                <SidebarSectionDragOverlay sidebarStyle={leftSidebarStyle} />
              </DndContext>

              {chatPanelSelected ? (
                <SidebarChatPanel isVisible={sidebarOpen && chatPanelSelected} />
              ) : null}

              <div
                className="relative mt-auto shrink-0"
                hidden={workflowsSelected || chatPanelSelected}
              >
                <SetupScriptPromptCard />

                <SidebarToolbar
                  workspaceBoardOpen={workspaceBoardOpen}
                  workspaceBoardDragPreviewOpen={workspaceBoardDragPreviewOpen}
                  onWorkspaceBoardToggle={toggleWorkspaceBoard}
                />
              </div>
            </>
          )}

          {showWorkspaceControls && !botsPanelSelected ? (
            <SidebarProjectDropOverlay affordance={affordance} />
          ) : null}
        </div>

        {sidebarOpen && (
          <WorkspaceListResizeHandle
            side={side}
            drawerCoversSeam={drawerCoversSeam}
            isResizing={isResizing}
            onResizeStart={onResizeStart}
          />
        )}
      </div>

      <SidebarWorkspaceDialogs />
      {sidebarOpen ? (
        <WorkspaceKanbanDrawer
          leftSidebarStyle={leftSidebarStyle}
          open={workspaceBoardRenderedOpen}
          statusBarVisible={statusBarVisible}
          dragPreview={workspaceBoardDragPreviewOpen}
          preserveOpenForMenu={workspaceBoardMenuOpen}
          onOpenChange={handleWorkspaceBoardOpenChange}
          onMenuOpenChange={setWorkspaceBoardMenuOpen}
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
    </TooltipProvider>
  )
}

export default React.memo(Sidebar)
