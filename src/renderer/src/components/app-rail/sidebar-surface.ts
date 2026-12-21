import type { AppState } from '@/store/types'
import { selectChatRailPanel } from '@/app-shell/sidebar-chat-dock'
import { selectBotsRailPanel, selectRailPageHidesWorkspaceList } from './app-rail-layout'

/** The single surface that owns the workspace-side content slot. */
export type SidebarSurface = 'workspaces' | 'activity' | 'bots' | 'chat' | 'workflow' | 'page'

export type SidebarSurfaceFlags = {
  workflowsSelected: boolean
  botsPanelSelected: boolean
  chatPanelSelected: boolean
}

/** Resolve the selected surface once so layout and navigation cannot disagree about ownership. */
export function selectSidebarSurface(state: AppState): SidebarSurface {
  if (state.activeView === 'workbench') {
    return 'workflow'
  }
  if (selectRailPageHidesWorkspaceList(state)) {
    return 'page'
  }
  // Chat is hosted in the dedicated right column while a workspace is open.
  // Keep the workspace list as the left-column surface so the shell remains three-column.
  if (selectChatRailPanel(state)) {
    return 'workspaces'
  }
  if (selectBotsRailPanel(state)) {
    return 'bots'
  }
  return state.sidebarBody === 'agents' ? 'activity' : 'workspaces'
}

export function resolveSidebarSurfaceFlags(surface: SidebarSurface): SidebarSurfaceFlags {
  return {
    workflowsSelected: surface === 'workflow',
    botsPanelSelected: surface === 'bots',
    chatPanelSelected: surface === 'chat'
  }
}
