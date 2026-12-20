import { DEFAULT_TOOLS_PANEL_SIDE, resolveActivityBarItemSide } from '@/app-shell/workspace-docking'
import { defaultFileSearchState } from '../editor/search/file-search-state'
import type { EditorSet } from '../editor/types/editor-set-get'
import type { RightSidebarState } from './right-sidebar-state'

type RightSidebarNavigationActions = Pick<
  RightSidebarState,
  | 'showRightSidebarFiles'
  | 'showRightSidebarSearch'
  | 'showAiVaultSearch'
  | 'clearAiVaultSearchFocusRequest'
>

export function createRightSidebarNavigationActions(set: EditorSet): RightSidebarNavigationActions {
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
    // Settings sends the user here. The panel owns scope, so this asks rather than writes.
    showAiVaultSearch: () =>
      set((s) => ({
        rightSidebarOpen: true,
        rightSidebarOpenBySide: {
          ...s.rightSidebarOpenBySide,
          [resolveActivityBarItemSide(
            'vault',
            s.activityBarSideById,
            DEFAULT_TOOLS_PANEL_SIDE,
            s.rightSidebarIsBotSurface
          )]: true
        },
        rightSidebarTab: 'vault' as const,
        rightSidebarTabBySide: {
          ...s.rightSidebarTabBySide,
          [resolveActivityBarItemSide(
            'vault',
            s.activityBarSideById,
            DEFAULT_TOOLS_PANEL_SIDE,
            s.rightSidebarIsBotSurface
          )]: 'vault' as const
        },
        rightSidebarRouteRequestId: s.rightSidebarRouteRequestId + 1,
        aiVaultSearchFocusRequested: true
      })),
    clearAiVaultSearchFocusRequest: () => set({ aiVaultSearchFocusRequested: false })
  }
}
