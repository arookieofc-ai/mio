import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { SYNC_FIT_PANES_EVENT } from '@/constants/terminal'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { resolveLeftSidebarStyleVariables } from '@/app-shell/appearance/left-sidebar-appearance'
import { selectWorktreeCreationSurfaceShown } from '@/lib/workspace/creation/worktree-creation-surface'
import { useAppStore } from '../../store/index'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../shared/workspace/identity/floating-workspace-id'
import { isPairedWebClientWindow, supportsLinuxTilingWindowMode } from './app-window-chrome'
import { selectActiveTerminalChromeState } from './active-terminal-chrome-selector'
import {
  selectToolsPanelOpenOnSide,
  selectToolsPanelSide,
  selectWorkspaceSidebarSide
} from '../workspace-docking'
import {
  selectAppRailVisible,
  selectRailPageHidesWorkspaceList
} from '../../components/app-rail/app-rail-layout'
import { selectChatRailPanel } from '../sidebar-chat-dock'
import {
  hasRequestedBackgroundTerminalWorktreeMount,
  subscribeBackgroundTerminalWorktreeMountRequests
} from '../../components/terminal/workspace-mounting/background-terminal-worktree-mount'

export type AppChromeLayout = ReturnType<typeof useAppChromeLayout>

/** Derive titlebar, tab-strip ownership and surface mount decisions from store state. */
export function useAppChromeLayout() {
  const activeView = useAppStore((s) => s.activeView)
  const savedSidebarOpen = useAppStore((s) => s.sidebarOpen)
  // With the rail on, a rail page fills the width: the list collapses for layout only and the saved state is kept.
  const listHiddenByRailPage = useAppStore(selectRailPageHidesWorkspaceList)
  const sidebarOpen = savedSidebarOpen && !listHiddenByRailPage
  const chatRailPanelActive = useAppStore(selectChatRailPanel)
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const workspaceListOpen = sidebarOpen
  const rightSidebarTab = useAppStore((s) => s.rightSidebarTab)
  const rightSidebarExplorerView = useAppStore((s) => s.rightSidebarExplorerView)
  const isFullScreen = useAppStore((s) => s.isFullScreen)
  const settings = useAppStore((s) => s.settings)
  const toolsPanelSide = useAppStore(selectToolsPanelSide)
  const workspaceSidebarSide = useAppStore(selectWorkspaceSidebarSide)
  const leftToolsPanelOpen = useAppStore((s) => selectToolsPanelOpenOnSide(s, 'left'))
  const showRightSidebarControls = canShowRightSidebarForView(activeView)
  const appRailVisible = useAppStore(selectAppRailVisible)
  const activePendingCreationId = useAppStore((s) => s.activePendingCreationId)
  // Booleans only: App owns this hook, and raw active ids would re-render the whole app on every workspace switch.
  const { hasActiveWorktree, hasTabBar, activeTabCanExpand, effectiveActiveTabExpanded } =
    useAppStore(
      useShallow((s) => {
        const chrome = selectActiveTerminalChromeState(s)
        return {
          hasActiveWorktree: chrome.activeWorktreeId !== null,
          hasTabBar: chrome.tabCount >= 2,
          activeTabCanExpand: chrome.activeTabCanExpand,
          effectiveActiveTabExpanded: chrome.effectiveActiveTabExpanded
        }
      })
    )
  const backgroundTerminalMountRequested = useSyncExternalStore(
    subscribeBackgroundTerminalWorktreeMountRequests,
    hasRequestedBackgroundTerminalWorktreeMount,
    hasRequestedBackgroundTerminalWorktreeMount
  )

  const leftSidebarStyle = useMemo(() => resolveLeftSidebarStyleVariables(settings), [settings])

  // Floating tabs need workbench unsaved-close/quit protection even without an active workspace.
  const floatingWorkspaceHasTabs = useAppStore(
    (s) => (s.unifiedTabsByWorktree[FLOATING_TERMINAL_WORKTREE_ID]?.length ?? 0) > 0
  )
  const canMountTerminalWorkbenchNow =
    hasActiveWorktree || backgroundTerminalMountRequested || floatingWorkspaceHasTabs
  // Use state so discarded renders cannot leak the mount latch; the OR below covers this render.
  const [hasMountedTerminalWorkbench, setHasMountedTerminalWorkbench] = useState(false)
  if (canMountTerminalWorkbenchNow && !hasMountedTerminalWorkbench) {
    setHasMountedTerminalWorkbench(true)
  }
  // Lazy-mount for tabs, then retain hidden panes through temporary null selection during sleep/shutdown.
  const shouldMountTerminalWorkbench = canMountTerminalWorkbenchNow || hasMountedTerminalWorkbench
  // Creation owns faux chrome throughout; retain the previous workspace without its real chrome.
  const creationLayoutActive = useAppStore(selectWorktreeCreationSurfaceShown)
  const workspaceChromeActive =
    activeView === 'terminal' && hasActiveWorktree && !creationLayoutActive
  // Activity/Space own full pages and hide the workspace sidebar.
  const showSidebar =
    activeView !== 'settings' && activeView !== 'activity' && activeView !== 'space'
  const leftWorkspaceSidebarOpen =
    showSidebar && workspaceListOpen && workspaceSidebarSide === 'left'

  // Fit terminals before paint in the width-change frame to avoid transient wrong sizes.
  useLayoutEffect(() => {
    window.dispatchEvent(new CustomEvent(SYNC_FIT_PANES_EVENT))
  }, [
    sidebarOpen,
    workspaceSidebarSide,
    chatRailPanelActive,
    rightSidebarOpen,
    toolsPanelSide,
    leftToolsPanelOpen
  ])

  const tilingWindowMode = supportsLinuxTilingWindowMode && settings?.linuxTilingWindowMode === true
  const canDragWindow = !isPairedWebClientWindow() && !tilingWindowMode

  return {
    activeView,
    activePendingCreationId,
    activeTabCanExpand,
    appRailVisible,
    canDragWindow,
    collapsedSidebarHeaderWidth: 0,
    islands: true,
    creationLayoutActive,
    showLanding: activeView === 'terminal' && !hasActiveWorktree && !creationLayoutActive,
    isFullScreen,
    leftSidebarStyle,
    rightSidebarExplorerView,
    rightSidebarOpen,
    rightSidebarTab,
    toolsPanelSide,
    leftToolsPanelOpen,
    workspaceSidebarSide,
    leftWorkspaceSidebarOpen,
    shouldMountTerminalWorkbench,
    showSidebar,
    showRightSidebarControls,
    showTitlebarAppName: settings?.showTitlebarAppName !== false,
    showTitlebarExpandButton: workspaceChromeActive && !hasTabBar && effectiveActiveTabExpanded,
    // Whether the list shows (the saved state, except collapsed on a rail page).
    sidebarOpen,
    workspaceListOpen,
    listHiddenByRailPage,
    // Retained workbench panes need a separate visibility condition.
    terminalWorkbenchVisible: workspaceChromeActive,
    workspaceChromeActive
  }
}
