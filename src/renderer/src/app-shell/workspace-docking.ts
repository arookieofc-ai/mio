import type {
  ActiveRightSidebarTab,
  ActivityBarPosition,
  ActivityBarSide,
  ActivityBarSideById
} from '../../../shared/ui-chrome/ui-chrome-types'
import { selectBotsEnabled } from '@/lib/bot-feature-policy'
import {
  selectAppRailVisible,
  selectBotsRailPanel,
  selectWorkflowPage
} from '@/components/app-rail/app-rail-layout'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import type { AppState } from '@/store/types'

export const WORKSPACE_SIDEBAR_SIDE = 'right'
export const DEFAULT_TOOLS_PANEL_SIDE = 'right'
export const APP_RAIL_BOTS_DOCK_ID = 'app-rail:bots'
export const DEFAULT_APP_RAIL_BOTS_SIDE: ActivityBarSide = 'right'

const BOT_PAGE_SIDE_KEY_PREFIX = 'bot:'
const BOT_PAGE_TAB_IDS = new Set<string>(['bot-activity', 'bot-connectors', 'bot-chats'])

export function isBotsDockedLeft(sideById: ActivityBarSideById): boolean {
  return sideById[APP_RAIL_BOTS_DOCK_ID] === 'left'
}

export function selectBotsDockedLeft(
  state: Pick<
    AppState,
    | 'settings'
    | 'mioProfileAuthStatus'
    | 'activityBarPosition'
    | 'activityBarSideById'
    | 'activeView'
  >
): boolean {
  return (
    selectAppRailVisible(state) &&
    selectBotsEnabled(state) &&
    state.activityBarPosition === 'side' &&
    canShowRightSidebarForView(state.activeView) &&
    isBotsDockedLeft(state.activityBarSideById)
  )
}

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

export function resolveActivityBarItemSide(
  itemId: string,
  sideById: ActivityBarSideById,
  defaultSide: ActivityBarSide = DEFAULT_TOOLS_PANEL_SIDE,
  isBotSurface = false
): ActivityBarSide {
  const effectiveDefault: ActivityBarSide =
    isBotSurface && isBotsDockedLeft(sideById) ? 'right' : defaultSide
  const stored = sideById[activityBarSideStorageKey(itemId, isBotSurface)]
  return stored === 'left' || stored === 'right' ? stored : effectiveDefault
}

export function buildBotsDockSideUpdate(
  sideById: ActivityBarSideById,
  side: ActivityBarSide
): ActivityBarSideById {
  const next: ActivityBarSideById = {}
  for (const [key, value] of Object.entries(sideById)) {
    if (
      key === APP_RAIL_BOTS_DOCK_ID ||
      BOT_PAGE_TAB_IDS.has(key) ||
      key.startsWith(BOT_PAGE_SIDE_KEY_PREFIX)
    ) {
      continue
    }
    next[key] = value
  }
  if (side === 'left') {
    next[APP_RAIL_BOTS_DOCK_ID] = 'left'
  }
  return next
}

export function selectToolsPanelSide(state: {
  activityBarPosition: ActivityBarPosition
  activityBarSideById: ActivityBarSideById
  rightSidebarEffectiveTab: ActiveRightSidebarTab | null
  rightSidebarTab: ActiveRightSidebarTab
  rightSidebarTabBySide?: Partial<Record<ActivityBarSide, ActiveRightSidebarTab>>
  settings?: Pick<AppState, 'settings'>['settings']
  rightSidebarIsBotSurface?: boolean
}): ActivityBarSide {
  const activeTab = state.rightSidebarEffectiveTab ?? state.rightSidebarTab
  const defaultSide = DEFAULT_TOOLS_PANEL_SIDE
  return state.activityBarPosition === 'side'
    ? resolveActivityBarItemSide(
        activeTab,
        state.activityBarSideById,
        defaultSide,
        state.rightSidebarIsBotSurface === true
      )
    : defaultSide
}

export function selectToolsPanelOpenOnSide(
  state: {
    activityBarPosition: ActivityBarPosition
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
  if (state.activityBarPosition === 'side' && state.rightSidebarOpenBySide) {
    return state.rightSidebarOpenBySide[side] === true
  }
  return state.rightSidebarOpen && selectToolsPanelSide(state) === side
}

export function selectWorkspaceSidebarSide(
  state: Parameters<typeof selectBotsDockedLeft>[0] & Pick<AppState, 'sidebarBotsSelected'>
): ActivityBarSide {
  if (
    state.settings?.workbenchLayout === 'islands' ||
    state.settings?.workbenchLayout === 'compact'
  ) {
    return 'left'
  }
  return selectBotsDockedLeft(state) && selectBotsRailPanel(state) && !selectWorkflowPage(state)
    ? 'left'
    : WORKSPACE_SIDEBAR_SIDE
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
