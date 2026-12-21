import { memo, Suspense, useCallback, useRef, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { useBotShareReceiveRequest } from '@/components/bots/sharing/bot-share-receive-open'
import { useHandToBotRequest } from '@/components/bots/hand-to-bot/hand-to-bot-open'
import { pendingCreationOpensNativeChat } from '@/lib/workspace/creation/pending-worktree-creation'
import Sidebar from '../components/sidebar/index'
import { AppRail } from '../components/app-rail/AppRail'
import { AppRailPopupSide } from '../components/app-rail/app-rail-popup-side'
import RightSidebar from '../components/right-sidebar/RightSidebar'
import { RecoverableRenderErrorBoundary } from '../components/error-boundaries/RecoverableRenderErrorBoundary'
import { FloatingTerminalToggleButton } from '../components/floating-terminal/trigger/FloatingTerminalToggleButton'
import { TerminalWorkbenchContainer } from '../components/terminal/workbench/TerminalWorkbenchContainer'
import type { VirtualizedScrollAnchor } from '../lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import { TitlebarLeftControls } from './chrome/TitlebarLeftControls'
import { AppShellLeftColumn } from './chrome/AppShellLeftColumn'
import { useNarrowWorkspaceSidebars } from './chrome/use-narrow-workspace-sidebars'
import { useRailPageFocusRecovery } from './chrome/use-rail-page-focus-recovery'
import { DEFAULT_TOOLS_PANEL_SIDE } from './workspace-docking'
import { WorkspaceRailDndProvider } from './WorkspaceRailDndContext'
import { ChatOverlayHostContext } from './sidebar-chat-dock'
import { useSidebarChatDockSync } from './use-sidebar-chat-dock-sync'
import { SharedWorkspaceTabDragProvider } from '../components/tab-group/WorkspaceTabDragLayer'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../shared/workspace/identity/floating-workspace-id'
import { EditorDebugLaunchTarget } from '../components/editor/debug/EditorDebugLaunchSlot'
import { TitlebarMainStrip } from './chrome/TitlebarMainStrip'
import type { AppChromeLayout } from './chrome/use-app-chrome-layout'
import type { FloatingWorkspacePanelState } from '../components/floating-terminal/workspace/use-floating-workspace-panel'

// Skips the shell render each workspace switch causes; its props only change on toggle.
const MemoFloatingTerminalToggleButton = memo(FloatingTerminalToggleButton)

const WorkspaceBottomPanel = lazy(
  () => import('../components/editor/workspace-panel/WorkspaceBottomPanel')
)
const Landing = lazy(() => import('../components/onboarding/landing/Landing'))
const WorktreeCreationPanel = lazy(
  () => import('../components/worktree-creation/WorktreeCreationPanel')
)
const PendingNativeChatCreation = lazy(
  () => import('../components/worktree-creation/PendingNativeChatCreation')
)
const AgendaPage = lazy(() => import('../components/agenda/AgendaPage'))
const TaskPage = lazy(() => import('../components/task-page/TaskPage'))
const AutomationsPage = lazy(() => import('../components/automations/AutomationsPage'))
const ActivityPrototypePage = lazy(() => import('../components/activity/ActivityPrototypePage'))
const Settings = lazy(() => import('../components/settings/Settings'))
const SkillsPage = lazy(() => import('../components/skills/SkillsPage'))
const ArtifactsPage = lazy(() => import('../components/artifacts/ArtifactsPage'))
const WorkbenchPage = lazy(() => import('../components/workbench/workbench-page'))
const ArchitecturePage = lazy(() => import('../components/architecture/ArchitecturePage'))
const WorkspaceSpacePage = lazy(() => import('../components/workspace-space/WorkspaceSpacePage'))
const MobilePage = lazy(() => import('../components/mobile/MobilePage'))
const PluginsPage = lazy(() => import('../components/plugins/PluginsPage'))
const HandToBotFlow = lazy(() =>
  import('../components/bots/hand-to-bot/HandToBotFlow').then((module) => ({
    default: module.HandToBotFlow
  }))
)
const BotTemplatesDialog = lazy(() => import('../components/bots/templates/BotTemplatesDialog'))
const BotShareReceiveFlow = lazy(() =>
  import('../components/bots/sharing/BotShareReceiveFlow').then((module) => ({
    default: module.BotShareReceiveFlow
  }))
)
const GitHubInstallMount = lazy(() =>
  import('../components/bots/github/GitHubInstallMount').then((module) => ({
    default: module.GitHubInstallMount
  }))
)
const Terminal = lazy(() => import('../components/terminal/workbench/Terminal'))

type WorktreeSidebarScrollRefs = {
  scrollOffsetRef: React.MutableRefObject<number>
  scrollAnchorRef: React.MutableRefObject<VirtualizedScrollAnchor>
}

function WorktreeSidebar({
  layout,
  scrollRefs
}: {
  layout: AppChromeLayout
  scrollRefs: WorktreeSidebarScrollRefs
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <RecoverableRenderErrorBoundary
      boundaryId="sidebar.worktrees"
      surface="sidebar"
      resetKey={layout.activeView}
      title={t('auto.App.1468601e7b', 'The workspace list hit an error.')}
      description={
        layout.workspaceChromeActive
          ? t(
              'auto.App.bdc71dddc9',
              'The active workspace remains open. Retry the list or switch views.'
            )
          : t(
              'auto.App.cba0fafda5',
              'The active page remains open. Retry the list or switch views.'
            )
      }
    >
      <Sidebar
        worktreeScrollOffsetRef={scrollRefs.scrollOffsetRef}
        worktreeScrollAnchorRef={scrollRefs.scrollAnchorRef}
      />
    </RecoverableRenderErrorBoundary>
  )
}

// A chat-bound creation shows the chat itself, usable before its worktree exists.
function PendingCreationSurface(props: {
  creationId: string
  reserveCollapsedSidebarHeaderSpace: boolean
}): React.JSX.Element {
  const opensChat = useAppStore((s) => {
    const entry = s.pendingWorktreeCreations[props.creationId]
    return entry ? pendingCreationOpensNativeChat(entry) : false
  })
  return opensChat ? <PendingNativeChatCreation {...props} /> : <WorktreeCreationPanel {...props} />
}

function BotShareReceiveMount(): React.JSX.Element | null {
  const request = useBotShareReceiveRequest()
  return request ? (
    <Suspense fallback={null}>
      <BotShareReceiveFlow key={request.key} request={request} />
    </Suspense>
  ) : null
}

function BotTemplatesMount(): React.JSX.Element | null {
  const open = useAppStore((s) => s.activeModal === 'bot-templates')
  return open ? (
    <Suspense fallback={null}>
      <BotTemplatesDialog />
    </Suspense>
  ) : null
}

function HandToBotMount(): React.JSX.Element | null {
  const request = useHandToBotRequest()
  return request ? (
    <Suspense fallback={null}>
      <HandToBotFlow key={request.key} request={request} />
    </Suspense>
  ) : null
}

function ActivePage({ layout }: { layout: AppChromeLayout }): React.JSX.Element {
  const { activeView, activePendingCreationId, creationLayoutActive } = layout
  return (
    <>
      {activeView === 'settings' ? <Settings /> : null}
      {activeView === 'skills' ? <SkillsPage /> : null}
      {activeView === 'artifacts' ? <ArtifactsPage /> : null}
      {activeView === 'workbench' ? <WorkbenchPage /> : null}
      {activeView === 'architecture' ? <ArchitecturePage /> : null}
      {activeView === 'agenda' ? <AgendaPage /> : null}
      {activeView === 'tasks' ? <TaskPage /> : null}
      {activeView === 'automations' ? <AutomationsPage /> : null}
      {activeView === 'activity' ? <ActivityPrototypePage /> : null}
      {activeView === 'space' ? <WorkspaceSpacePage /> : null}
      {activeView === 'mobile' ? <MobilePage /> : null}
      {activeView === 'plugins' ? <PluginsPage /> : null}
      <BotShareReceiveMount />
      <BotTemplatesMount />
      <HandToBotMount />
      <Suspense fallback={null}>
        <GitHubInstallMount />
      </Suspense>
      {activeView === 'terminal' && creationLayoutActive && activePendingCreationId ? (
        <PendingCreationSurface
          creationId={activePendingCreationId}
          reserveCollapsedSidebarHeaderSpace={
            layout.headerOverTools || layout.leftTitlebarChromeLayout.isFloating
          }
        />
      ) : null}
      {layout.showLanding ? <Landing /> : null}
    </>
  )
}

export function AppWorkspaceShell(props: {
  layout: AppChromeLayout
  floatingWorkspace: FloatingWorkspacePanelState
}): React.JSX.Element {
  const t = useTranslate()
  const { layout, floatingWorkspace } = props
  const shellRef = useRef<HTMLDivElement>(null)
  useNarrowWorkspaceSidebars(shellRef, layout.showRightSidebarControls)
  useSidebarChatDockSync()
  const activeDragWorktreeId = useAppStore((s) =>
    s.activeWorktreeId && s.activeWorktreeId !== FLOATING_TERMINAL_WORKTREE_ID
      ? s.activeWorktreeId
      : null
  )
  const [chatOverlayHost, setChatOverlayHost] = useState<HTMLDivElement | null>(null)
  const titlebarLeftControls = <TitlebarLeftControls layout={layout} />
  const pageColumnRef = useRef<HTMLDivElement | null>(null)
  useRailPageFocusRecovery(pageColumnRef)
  const [launchTarget, setLaunchTarget] = useState<HTMLDivElement | null>(null)
  const [panelToolsDock, setPanelToolsDock] = useState<HTMLDivElement | null>(null)
  const [leftRailToolsDock, setLeftRailToolsDock] = useState<HTMLDivElement | null>(null)
  const titlebarMainStrip = <TitlebarMainStrip layout={layout} launchRef={setLaunchTarget} />
  // Keep scroll memory above sidebar view remounts to preserve list position.
  const scrollOffsetRef = useRef(0)
  const scrollAnchorRef = useRef<VirtualizedScrollAnchor>(null)
  const sidebarScrollRefs = { scrollOffsetRef, scrollAnchorRef }
  const { setOpenWithFocus } = floatingWorkspace
  // `mio plugin shot` captures the right sidebar, which the parked launcher floats over.
  const capturingPluginShot = usePluginViewCaptureStore((s) => s.capturing)
  const toggleFloatingWorkspace = useCallback(
    () => setOpenWithFocus((open) => !open),
    [setOpenWithFocus]
  )
  const [leftToolsDock, setLeftToolsDock] = useState<HTMLDivElement | null>(null)
  const [rightToolsDock, setRightToolsDock] = useState<HTMLDivElement | null>(null)
  // Keep workspace panel actions with the App Rail when it is mounted. The panel body remains in the workbench.
  const workspacePanelToolsDock = leftRailToolsDock ?? panelToolsDock
  const toolsSidebar = layout.showRightSidebarControls ? (
    <RecoverableRenderErrorBoundary
      boundaryId="right-sidebar"
      surface="right-sidebar"
      resetKey={
        layout.rightSidebarTab === 'explorer'
          ? `${layout.rightSidebarTab}:${layout.rightSidebarExplorerView}`
          : layout.rightSidebarTab
      }
      title={t('auto.App.ed6b168d00', 'The right sidebar hit an error.')}
      description={t(
        'auto.App.8d1e160ed1',
        'Retry the sidebar or switch tabs to reload this surface.'
      )}
    >
      <RightSidebar
        defaultSide={DEFAULT_TOOLS_PANEL_SIDE}
        leftDock={leftToolsDock}
        leftRailDock={layout.appRailVisible ? leftRailToolsDock : undefined}
        panelToolsRef={
          layout.islands && layout.workspaceChromeActive ? setPanelToolsDock : undefined
        }
        rightDock={rightToolsDock}
      />
    </RecoverableRenderErrorBoundary>
  ) : null

  return (
    // Avoid active-worktree reset keys that remount whole surfaces during wake.
    <RecoverableRenderErrorBoundary
      boundaryId="app.workspace-shell"
      surface="workspace-shell"
      resetKey={layout.activeView}
      title={t('auto.App.df1d56bf87', 'The workspace shell hit an error.')}
      description={t(
        'auto.App.8504ddf267',
        'The app is still running. Retry the shell or use the menu to report the crash details.'
      )}
    >
      {layout.islands && (
        <div className="titlebar workbench-titlebar">
          {titlebarLeftControls}
          {titlebarMainStrip}
        </div>
      )}
      <div
        ref={shellRef}
        data-tool-workspace=""
        className="flex flex-row flex-1 min-h-0 overflow-hidden"
        data-rail-page-active={layout.listHiddenByRailPage ? '' : undefined}
      >
        <div data-left-tool-column="" className="relative flex min-h-0 shrink-0">
          {layout.headerOverTools && layout.leftTitlebarChromeLayout.shouldMount ? (
            <div
              className={`titlebar-left absolute top-0 left-0 z-10${
                !layout.leftToolsPanelOpen
                  ? layout.leftWorkspaceSidebarOpen
                    ? ' titlebar-left-floating w-max'
                    : ' titlebar-left-floating w-max border-r border-border'
                  : ' right-0 min-w-max border-r border-border'
              }`}
            >
              {titlebarLeftControls}
            </div>
          ) : null}
          <div
            ref={setLeftToolsDock}
            className={`relative flex min-h-0 shrink-0${
              layout.headerOverTools && layout.leftTitlebarChromeLayout.shouldMount
                ? ' bg-sidebar pt-(--app-header-height)'
                : ''
            }`}
          />
        </div>
        {/* Keep the non-workspace titlebar from spanning the right sidebar. */}
        <div className="flex flex-col flex-1 min-w-0 min-h-0">
          {/* Workspace tab groups reach the top; other pages retain the titlebar. */}
          {!layout.islands && !layout.leftTitlebarChromeLayout.shouldMount ? (
            <div className="titlebar">
              <div className="flex items-center shrink-0 mr-2">{titlebarLeftControls}</div>
              {titlebarMainStrip}
            </div>
          ) : null}
          <div
            ref={setChatOverlayHost}
            className={`relative flex ${layout.workspaceSidebarSide === 'left' ? 'flex-row' : 'flex-row-reverse'} flex-1 min-h-0 overflow-hidden`}
          >
            <ChatOverlayHostContext.Provider value={chatOverlayHost}>
              <SharedWorkspaceTabDragProvider
                worktreeId={activeDragWorktreeId}
                enabled={layout.terminalWorkbenchVisible}
              >
                <AppShellLeftColumn
                  layout={layout}
                  list={<WorktreeSidebar layout={layout} scrollRefs={sidebarScrollRefs} />}
                />
                <div
                  className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden"
                  data-workspace-shell-content=""
                >
                  {/* Every page sits under the top bar; window controls and board sheets rely on it. */}
                  {layout.stackedSidebarOpen ? (
                    <div className="titlebar">{titlebarMainStrip}</div>
                  ) : null}
                  {/* Why: overflow-clip (not hidden) so focus or scrollIntoView can't scroll the frame and expose a strip below the page. */}
                  <div
                    data-workbench-center=""
                    className="relative flex flex-1 min-w-0 min-h-0 overflow-clip"
                  >
                    <EditorDebugLaunchTarget.Provider value={launchTarget}>
                      <div
                        ref={pageColumnRef}
                        data-app-page-column=""
                        className="flex flex-1 min-w-0 min-h-0 flex-col"
                      >
                        {layout.islands && layout.workspaceChromeActive && (
                          <div id="titlebar-tabs" className="shrink-0 empty:hidden" />
                        )}
                        {layout.shouldMountTerminalWorkbench ? (
                          <TerminalWorkbenchContainer isVisible={layout.terminalWorkbenchVisible}>
                            <Suspense fallback={null}>
                              <RecoverableRenderErrorBoundary
                                boundaryId="terminal.workbench"
                                surface="terminal-workbench"
                                resetKey="terminal"
                                title={t(
                                  'auto.App.5a9519aef0',
                                  'The workspace workbench hit an error.'
                                )}
                                description={t(
                                  'auto.App.98d4ea2823',
                                  'Terminal, browser, or editor rendering failed in this workspace. Retry to remount it.'
                                )}
                              >
                                <Terminal />
                              </RecoverableRenderErrorBoundary>
                            </Suspense>
                          </TerminalWorkbenchContainer>
                        ) : null}
                        <Suspense fallback={null}>
                          <RecoverableRenderErrorBoundary
                            boundaryId={`page.${layout.activeView}`}
                            surface="page"
                            resetKey={layout.activeView}
                            title={t('auto.App.b7a714db1e', 'This page hit an error.')}
                            description={t(
                              'auto.App.03a14f6b5b',
                              'Retry the page or navigate to another Mio surface.'
                            )}
                          >
                            <ActivePage layout={layout} />
                          </RecoverableRenderErrorBoundary>
                        </Suspense>
                      </div>
                    </EditorDebugLaunchTarget.Provider>
                    {floatingWorkspace.showToggleButton && !capturingPluginShot ? (
                      <MemoFloatingTerminalToggleButton
                        open={floatingWorkspace.open}
                        onToggle={toggleFloatingWorkspace}
                      />
                    ) : null}
                  </div>
                  {layout.workspaceChromeActive && (
                    <Suspense fallback={null}>
                      <WorkspaceBottomPanel toolsDock={workspacePanelToolsDock} />
                    </Suspense>
                  )}
                </div>
              </SharedWorkspaceTabDragProvider>
            </ChatOverlayHostContext.Provider>
          </div>
        </div>
        <div ref={setRightToolsDock} className="relative flex min-h-0 shrink-0" />
        <WorkspaceRailDndProvider>
          {toolsSidebar}
          {layout.appRailVisible ? (
            <div className="order-first flex min-h-0 shrink-0 flex-col">
              {!layout.islands && <div aria-hidden className="titlebar shrink-0" />}
              <AppRailPopupSide.Provider value="right">
                <AppRail
                  listVisible={layout.showSidebar && layout.workspaceListOpen}
                  style={layout.leftSidebarStyle}
                  toolsDockRef={setLeftRailToolsDock}
                />
              </AppRailPopupSide.Provider>
            </div>
          ) : null}
        </WorkspaceRailDndProvider>
      </div>
    </RecoverableRenderErrorBoundary>
  )
}
