import type { EditorGet, EditorSet } from '../editor/types/editor-set-get'
import {
  DEFAULT_ACTIVITY_BAR_POSITION,
  type ActiveRightSidebarTab,
  type ActivityBarPosition,
  type ActivityBarSide,
  type ActivityBarSideById,
  type RightSidebarExplorerView
} from '../../../../../shared/ui-chrome/ui-chrome-types'
import {
  activityBarSideStorageKey,
  buildBotsDockSideUpdate,
  DEFAULT_TOOLS_PANEL_SIDE,
  resolveActivityBarItemSide
} from '@/app-shell/workspace-docking'
import { createRightSidebarNavigationActions } from './right-sidebar-navigation-actions'

export type RightSidebarOpenBySide = Record<ActivityBarSide, boolean>
export type RightSidebarTabBySide = Record<ActivityBarSide, ActiveRightSidebarTab>

export type RightSidebarState = {
  rightSidebarOpen: boolean
  /** Whether each side's tool-window panel is expanded. */
  rightSidebarOpenBySide: RightSidebarOpenBySide
  rightSidebarWidth: number
  rightSidebarTab: ActiveRightSidebarTab
  /** The last selected tool window on each side. */
  rightSidebarTabBySide: RightSidebarTabBySide
  rightSidebarExplorerView: RightSidebarExplorerView
  rightSidebarRouteRequestId: number
  /** Whether the latest route asked Agents to focus its search box (keyboard activation of its tab). */
  rightSidebarRouteFocusesVaultSearch: boolean
  /** Set to ask the Agent Session Search panel to widen to all computers and focus its box. */
  aiVaultSearchFocusRequested: boolean
  rightSidebarTabByWorktree: Record<string, ActiveRightSidebarTab>
  rightSidebarExplorerViewByWorktree: Record<string, RightSidebarExplorerView>
  /** In memory: the tab the mounted sidebar renders, which differs from rightSidebarTab when that tab is hidden here. */
  rightSidebarEffectiveTab: ActiveRightSidebarTab | null
  /** In memory: whether the mounted sidebar is showing a bot or bot-group surface. */
  rightSidebarIsBotSurface: boolean
  activityBarOrder: string[]
  /** Bot pages keep their own order, so their tabs never move workspace tabs. */
  activityBarBotOrder: string[]
  activityBarHidden: string[]
  appRailOrder: string[]
  setActivityBarOrder: (order: string[]) => void
  setActivityBarBotOrder: (order: string[]) => void
  setActivityBarHidden: (hidden: string[]) => void
  setAppRailOrder: (order: string[]) => void
  activityBarPosition: ActivityBarPosition
  activityBarSideById: ActivityBarSideById
  toggleRightSidebar: () => void
  setRightSidebarOpen: (open: boolean) => void
  setRightSidebarSideOpen: (side: ActivityBarSide, open: boolean) => void
  setRightSidebarSideTab: (
    side: ActivityBarSide,
    tab: ActiveRightSidebarTab,
    options?: { focusVaultSearch?: boolean }
  ) => void
  setRightSidebarWidth: (width: number) => void
  setRightSidebarTab: (tab: ActiveRightSidebarTab, options?: { focusVaultSearch?: boolean }) => void
  setRightSidebarExplorerView: (view: RightSidebarExplorerView) => void
  showRightSidebarFiles: () => void
  showRightSidebarSearch: (payload?: {
    query?: string | null
    includePattern?: string | null
  }) => void
  showAiVaultSearch: () => void
  clearAiVaultSearchFocusRequest: () => void
  setRightSidebarEffectiveTab: (tab: ActiveRightSidebarTab | null) => void
  setRightSidebarIsBotSurface: (isBotSurface: boolean) => void
  setActivityBarPosition: (position: ActivityBarPosition) => void
  setActivityBarSide: (
    tab: ActiveRightSidebarTab,
    side: ActivityBarSide,
    options?: { isBotSurface?: boolean }
  ) => void
  setAppRailBotsSide: (side: ActivityBarSide) => void
}

export function createRightSidebarState(set: EditorSet, _get: EditorGet): RightSidebarState {
  return {
    rightSidebarOpen: false,
    rightSidebarOpenBySide: { left: false, right: false },
    rightSidebarWidth: 280,
    rightSidebarTab: 'explorer',
    rightSidebarTabBySide: { left: 'explorer', right: 'explorer' },
    rightSidebarExplorerView: 'files',
    rightSidebarRouteRequestId: 0,
    rightSidebarRouteFocusesVaultSearch: false,
    aiVaultSearchFocusRequested: false,
    rightSidebarTabByWorktree: {},
    rightSidebarExplorerViewByWorktree: {},
    rightSidebarEffectiveTab: null,
    rightSidebarIsBotSurface: false,
    activityBarPosition: DEFAULT_ACTIVITY_BAR_POSITION,
    activityBarSideById: {},
    activityBarOrder: [],
    activityBarBotOrder: [],
    activityBarHidden: [],
    appRailOrder: [],
    setActivityBarOrder: (activityBarOrder) => set({ activityBarOrder }),
    setActivityBarBotOrder: (activityBarBotOrder) => set({ activityBarBotOrder }),
    setActivityBarHidden: (activityBarHidden) => set({ activityBarHidden }),
    setAppRailOrder: (appRailOrder) => set({ appRailOrder }),
    toggleRightSidebar: () =>
      set((s) => {
        const open = !s.rightSidebarOpen
        const side = resolveActivityBarItemSide(
          s.rightSidebarTab,
          s.activityBarSideById,
          DEFAULT_TOOLS_PANEL_SIDE,
          s.rightSidebarIsBotSurface
        )
        const rightSidebarOpenBySide = open
          ? { ...s.rightSidebarOpenBySide, [side]: true }
          : { left: false, right: false }
        return {
          rightSidebarOpen: open,
          rightSidebarOpenBySide
        }
      }),
    setRightSidebarOpen: (open) =>
      set((s) => {
        if (!open) {
          return {
            rightSidebarOpen: false,
            rightSidebarOpenBySide: { left: false, right: false }
          }
        }
        const side = resolveActivityBarItemSide(
          s.rightSidebarTab,
          s.activityBarSideById,
          DEFAULT_TOOLS_PANEL_SIDE,
          s.rightSidebarIsBotSurface
        )
        return {
          rightSidebarOpen: true,
          rightSidebarOpenBySide: { ...s.rightSidebarOpenBySide, [side]: true }
        }
      }),
    setRightSidebarSideOpen: (side, open) =>
      set((s) => {
        const rightSidebarOpenBySide = { ...s.rightSidebarOpenBySide, [side]: open }
        const rightSidebarOpen = rightSidebarOpenBySide.left || rightSidebarOpenBySide.right
        const activeSide = open
          ? side
          : rightSidebarOpenBySide.left
            ? 'left'
            : rightSidebarOpenBySide.right
              ? 'right'
              : side
        return {
          rightSidebarOpen,
          rightSidebarOpenBySide,
          rightSidebarTab: s.rightSidebarTabBySide[activeSide]
        }
      }),
    setRightSidebarSideTab: (side, tab, options) =>
      set((s) => {
        const rightSidebarTabBySide = { ...s.rightSidebarTabBySide, [side]: tab }
        const rightSidebarOpenBySide = { ...s.rightSidebarOpenBySide, [side]: true }
        return {
          rightSidebarOpen: true,
          rightSidebarOpenBySide,
          rightSidebarTabBySide,
          rightSidebarTab: tab,
          rightSidebarRouteRequestId: s.rightSidebarRouteRequestId + 1,
          rightSidebarRouteFocusesVaultSearch:
            tab === 'vault' && options?.focusVaultSearch === true,
          ...(tab === 'explorer' ? { rightSidebarExplorerView: 'files' as const } : {})
        }
      }),
    setRightSidebarWidth: (width) => set({ rightSidebarWidth: width }),
    setRightSidebarTab: (tab, options) =>
      set((s) => {
        const side = resolveActivityBarItemSide(
          tab,
          s.activityBarSideById,
          DEFAULT_TOOLS_PANEL_SIDE,
          s.rightSidebarIsBotSurface
        )
        const rightSidebarTabBySide = { ...s.rightSidebarTabBySide, [side]: tab }
        return {
          rightSidebarTab: tab,
          rightSidebarTabBySide,
          rightSidebarRouteRequestId: s.rightSidebarRouteRequestId + 1,
          rightSidebarRouteFocusesVaultSearch:
            tab === 'vault' && options?.focusVaultSearch === true,
          ...(tab === 'explorer' ? { rightSidebarExplorerView: 'files' as const } : {})
        }
      }),
    setRightSidebarExplorerView: (view) =>
      set((s) => ({
        rightSidebarExplorerView: view,
        rightSidebarRouteRequestId: s.rightSidebarRouteRequestId + 1,
        ...(s.activeWorktreeId
          ? {
              rightSidebarExplorerViewByWorktree: {
                ...s.rightSidebarExplorerViewByWorktree,
                [s.activeWorktreeId]: view
              }
            }
          : {})
      })),
    ...createRightSidebarNavigationActions(set),
    setRightSidebarEffectiveTab: (tab) =>
      set((s) => (s.rightSidebarEffectiveTab === tab ? {} : { rightSidebarEffectiveTab: tab })),
    setRightSidebarIsBotSurface: (isBotSurface) =>
      set((s) =>
        s.rightSidebarIsBotSurface === isBotSurface
          ? {}
          : { rightSidebarIsBotSurface: isBotSurface }
      ),
    setActivityBarPosition: (position) => set({ activityBarPosition: position }),
    setActivityBarSide: (tab, side, options) =>
      set((s) => {
        const key = activityBarSideStorageKey(tab, options?.isBotSurface === true)
        if (s.activityBarSideById[key] === side) {
          return s
        }
        const previousSide = resolveActivityBarItemSide(
          tab,
          s.activityBarSideById,
          DEFAULT_TOOLS_PANEL_SIDE,
          options?.isBotSurface === true
        )
        const activityBarSideById = { ...s.activityBarSideById, [key]: side }
        if (
          !s.rightSidebarOpenBySide[previousSide] ||
          s.rightSidebarTabBySide[previousSide] !== tab
        ) {
          return { activityBarSideById }
        }
        return {
          activityBarSideById,
          rightSidebarOpenBySide: {
            ...s.rightSidebarOpenBySide,
            [previousSide]: false,
            [side]: true
          },
          rightSidebarTabBySide: {
            ...s.rightSidebarTabBySide,
            [side]: tab
          },
          rightSidebarTab: tab
        }
      }),
    setAppRailBotsSide: (side) =>
      set((s) => {
        const next = buildBotsDockSideUpdate(s.activityBarSideById, side)
        const currentKeys = Object.keys(s.activityBarSideById)
        const nextKeys = Object.keys(next)
        if (
          currentKeys.length === nextKeys.length &&
          nextKeys.every((key) => s.activityBarSideById[key] === next[key])
        ) {
          return s
        }
        return { activityBarSideById: next }
      })
  }
}
