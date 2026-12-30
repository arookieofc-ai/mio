import { DEFAULT_TOOLS_PANEL_SIDE, resolveActivityBarItemSide } from '@/app-shell/workspace-docking'
import { defaultFileSearchState } from '../editor/search/file-search-state'
import { PROJECTS_SECTION_GROUP_KEY } from '../../../../../shared/sidebar-list/sections/group-keys'
import type { EditorGet, EditorSet } from '../editor/types/editor-set-get'
import type { RightSidebarState } from './right-sidebar-state'

type RightSidebarNavigationActions = Pick<
  RightSidebarState,
  | 'showRightSidebarFiles'
  | 'showRightSidebarSearch'
  | 'showAiVaultSearch'
  | 'showSessionHistory'
  | 'clearAiVaultSearchFocusRequest'
>

export function createRightSidebarNavigationActions(
  set: EditorSet,
  get: EditorGet
): RightSidebarNavigationActions {
  return {
    showRightSidebarFiles: () =>
      set((s) => ({
        rightSidebarOpen: true,
        rightSidebarOpenBySide: {
          ...s.rightSidebarOpenBySide,
          [resolveActivityBarItemSide(
            'explorer',
            s.activityBarSideById,
            DEFAULT_TOOLS_PANEL_SIDE,
            s.rightSidebarIsBotSurface
          )]: true
        },
        rightSidebarTab: 'explorer',
        rightSidebarTabBySide: {
          ...s.rightSidebarTabBySide,
          [resolveActivityBarItemSide(
            'explorer',
            s.activityBarSideById,
            DEFAULT_TOOLS_PANEL_SIDE,
            s.rightSidebarIsBotSurface
          )]: 'explorer'
        },
        rightSidebarExplorerView: 'files',
        rightSidebarRouteRequestId: s.rightSidebarRouteRequestId + 1,
        ...(s.activeWorktreeId
          ? {
              rightSidebarExplorerViewByWorktree: {
                ...s.rightSidebarExplorerViewByWorktree,
                [s.activeWorktreeId]: 'files'
              }
            }
          : {})
      })),
    showRightSidebarSearch: (payload) =>
      set((s) => {
        const next = {
          rightSidebarOpen: true,
          rightSidebarOpenBySide: {
            ...s.rightSidebarOpenBySide,
            [resolveActivityBarItemSide(
              'explorer',
              s.activityBarSideById,
              DEFAULT_TOOLS_PANEL_SIDE,
              s.rightSidebarIsBotSurface
            )]: true
          },
          rightSidebarTab: 'explorer' as const,
          rightSidebarTabBySide: {
            ...s.rightSidebarTabBySide,
            [resolveActivityBarItemSide(
              'explorer',
              s.activityBarSideById,
              DEFAULT_TOOLS_PANEL_SIDE,
              s.rightSidebarIsBotSurface
            )]: 'explorer' as const
          },
          rightSidebarExplorerView: 'search' as const,
          rightSidebarRouteRequestId: s.rightSidebarRouteRequestId + 1,
          ...(s.activeWorktreeId
            ? {
                rightSidebarExplorerViewByWorktree: {
                  ...s.rightSidebarExplorerViewByWorktree,
                  [s.activeWorktreeId]: 'search' as const
                }
              }
            : {})
        }
        if (!s.activeWorktreeId) {
          return next
        }

        const query = payload?.query?.trim() ? payload.query : null
        const includePattern = payload?.includePattern?.trim() ? payload.includePattern : null
        const current = s.fileSearchStateByWorktree[s.activeWorktreeId] || defaultFileSearchState()
        const shouldSeed = Boolean(query || (includePattern && current.query.trim()))
        const shouldFocus = !shouldSeed
        const nextSearchState = {
          ...current,
          ...(query ? { query } : {}),
          ...(includePattern ? { includePattern } : {}),
          ...(shouldSeed
            ? {
                results: null,
                resultOwner: null,
                loading: false,
                collapsedFiles: new Set<string>(),
                seedRequestId: (current.seedRequestId ?? 0) + 1
              }
            : {}),
          ...(shouldFocus ? { focusRequestId: (current.focusRequestId ?? 0) + 1 } : {})
        }

        return {
          ...next,
          fileSearchStateByWorktree: {
            ...s.fileSearchStateByWorktree,
            [s.activeWorktreeId]: nextSearchState
          }
        }
      }),
    showSessionHistory: () => {
      const state = get()
      const { rightSidebarTabBySide: tabs, rightSidebarOpenBySide: open } = state
      if (tabs.left === 'vault' || tabs.right === 'vault' || state.rightSidebarTab === 'vault') {
        const left = open.left && tabs.left !== 'vault'
        const right = open.right && tabs.right !== 'vault'
        set({
          rightSidebarTabBySide: {
            left: tabs.left === 'vault' ? 'explorer' : tabs.left,
            right: tabs.right === 'vault' ? 'explorer' : tabs.right
          },
          rightSidebarOpenBySide: { left, right },
          rightSidebarOpen: left || right,
          rightSidebarRouteRequestId: state.rightSidebarRouteRequestId + 1,
          rightSidebarTab: left ? tabs.left : right ? tabs.right : 'explorer'
        })
      }
      state.setSidebarBody('history')
      if (state.collapsedGroups.has(PROJECTS_SECTION_GROUP_KEY)) {
        state.toggleCollapsedGroup(PROJECTS_SECTION_GROUP_KEY)
      }
      state.setSidebarOpen(true)
    },
    showAiVaultSearch: () => {
      get().showSessionHistory()
      set({ aiVaultSearchFocusRequested: true })
    },
    clearAiVaultSearchFocusRequest: () => set({ aiVaultSearchFocusRequested: false })
  }
}
