import type {
  ActiveRightSidebarTab,
  ActivityBarPosition,
  ActivityBarSide,
  ActivityBarSideById
} from '../../../shared/ui-chrome/ui-chrome-types'
import type { AppState } from '@/store/types'

export const WORKSPACE_SIDEBAR_SIDE = 'left'
export const DEFAULT_TOOLS_PANEL_SIDE = 'right'
export const APP_RAIL_BOTS_DOCK_ID = 'app-rail:bots'

const BOT_PAGE_SIDE_KEY_PREFIX = 'bot:'
const BOT_PAGE_TAB_IDS = new Set<string>(['bot-activity', 'bot-connectors', 'bot-chats'])

export function activityBarItemId<T extends string>(tab: T): T | 'source-control' {
  return tab === 'checks' || tab === 'pr-checks' ? 'source-control' : tab
}

/** Bot pages store shared-tab sides (e.g. Files) separately so workspace Explorer stays independent. */
export function activityBarSideStorageKey(itemId: string, isBotSurface: boolean): string {
  if (!isBotSurface || BOT_PAGE_TAB_IDS.has(itemId)) {
    return activityBarItemId(itemId)
  }
  return `${BOT_PAGE_SIDE_KEY_PREFIX}${itemId}`
}

export function defaultActivityBarItemSide(itemId: string, isBotSurface = false): ActivityBarSide {
  if (isBotSurface || activityBarItemId(itemId) === 'agent-tasks') {
    return 'right'
  }
  return 'left'
}

export function resolveActivityBarItemSide(
  itemId: string,
  sideById: ActivityBarSideById,
  defaultSide?: ActivityBarSide,
  isBotSurface = false
): ActivityBarSide {
  const stored = sideById[activityBarSideStorageKey(itemId, isBotSurface)]
  return stored === 'left' || stored === 'right'
    ? stored
    : (defaultSide ?? defaultActivityBarItemSide(itemId, isBotSurface))
}

export function appRailItemSide(dragId: string, sideById: ActivityBarSideById): ActivityBarSide {
  return resolveActivityBarItemSide(dragId, sideById, 'left')
}

export function selectToolsPanelSide(state: {
  activityBarPosition?: ActivityBarPosition
  activityBarSideById: ActivityBarSideById
  rightSidebarEffectiveTab: ActiveRightSidebarTab | null
  rightSidebarTab: ActiveRightSidebarTab
  rightSidebarTabBySide?: Partial<Record<ActivityBarSide, ActiveRightSidebarTab>>
  settings?: Pick<AppState, 'settings'>['settings']
  rightSidebarIsBotSurface?: boolean
}): ActivityBarSide {
  const activeTab = state.rightSidebarEffectiveTab ?? state.rightSidebarTab
  return resolveActivityBarItemSide(
    activeTab,
    state.activityBarSideById,
    undefined,
    state.rightSidebarIsBotSurface === true
  )
}

export function selectToolsPanelOpenOnSide(
  state: {
    activityBarPosition?: ActivityBarPosition
    activityBarSideById: ActivityBarSideById
    rightSidebarEffectiveTab: ActiveRightSidebarTab | null
    rightSidebarTab: ActiveRightSidebarTab
    rightSidebarTabBySide?: Partial<Record<ActivityBarSide, ActiveRightSidebarTab>>
    rightSidebarOpen: boolean
    rightSidebarOpenBySide?: Partial<Record<ActivityBarSide, boolean>>
    settings?: Pick<AppState, 'settings'>['settings']
    rightSidebarIsBotSurface?: boolean
  },
  side: ActivityBarSide
): boolean {
  if (state.rightSidebarOpenBySide) {
    return state.rightSidebarOpenBySide[side] === true
  }
  return state.rightSidebarOpen && selectToolsPanelSide(state) === side
}

export function selectWorkspaceSidebarSide(_state?: unknown): ActivityBarSide {
  return WORKSPACE_SIDEBAR_SIDE
}

export function selectRightWorkspaceColumnOpen(
  state: Parameters<typeof selectToolsPanelSide>[0] &
    Parameters<typeof selectWorkspaceSidebarSide>[0] & {
      sidebarOpen: boolean
      rightSidebarOpen: boolean
      rightSidebarOpenBySide?: Partial<Record<ActivityBarSide, boolean>>
    }
): boolean {
  return (
    (state.sidebarOpen && selectWorkspaceSidebarSide(state) === 'right') ||
    selectToolsPanelOpenOnSide(state, 'right')
  )
}
