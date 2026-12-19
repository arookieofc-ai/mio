import { markHydratedBrowserPageHandles } from '../hosts/browser-initialization-presentation-ownership'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../../shared/workspace/identity/floating-workspace-id'
import { folderWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import type { BrowserSlice, BrowserSliceGet, BrowserSliceSet } from '../browser-slice-contract'
import { addAdditionalValidWorkspaceKeys } from '@/lib/workspace/persistence/workspace-session-hydration-keys'
import { buildValidWorktreeIdsForSessionHydration } from '../../../../../../shared/worktree/catalog/degraded-repo-worktree-validity'
import { destroyWorkspaceWebviews } from '../cleanup/browser-webview-cleanup'
import { projectHydratedBrowserSession } from './browser-hydration-state'
import { ensureBrowserClientHostsForRestoredPages } from '@/runtime/browser/client-hosting/restored-client-hosted-browser-host-attach'

import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../../../shared/workspace-layout/layout-owner-switch'

import { selectFolderWorkspaces } from '../../../workspaces/catalog/workspace-record-fields'
import { runtimeEnvironmentIdUnlessTwin } from '@/lib/workspace/ownership/resolve-owner'

export function createBrowserHydrationActions(
  set: BrowserSliceSet,
  get: BrowserSliceGet
): Pick<BrowserSlice, 'hydrateBrowserSession'> {
  return {
    hydrateBrowserSession: (session, options) => {
      const persistedTabsByWorktree = session.browserTabsByWorktree ?? {}
      const validIdsFor = (state: ReturnType<BrowserSliceGet>) => {
        const ids = buildValidWorktreeIdsForSessionHydration(
          state,
          Object.keys(persistedTabsByWorktree)
        )
        ids.add(FLOATING_TERMINAL_WORKTREE_ID)
        for (const workspace of selectFolderWorkspaces(state)) {
          ids.add(folderWorkspaceKey(workspace.id))
        }
        addAdditionalValidWorkspaceKeys(ids, options)
        return ids
      }
      const currentState = get()
      const validWorktreeIdsForCleanup = validIdsFor(currentState)

      // Why: destroy dropped workspaces' webviews before the pure reducer; no-op today (boot registry empty), defends future re-hydration callers.
      const droppedWorkspaceIds: string[] = []
      for (const [worktreeId, tabs] of Object.entries(persistedTabsByWorktree)) {
        if (!validWorktreeIdsForCleanup.has(worktreeId)) {
          for (const tab of tabs) {
            droppedWorkspaceIds.push(tab.id)
          }
        }
      }
      for (const workspaceId of droppedWorkspaceIds) {
        destroyWorkspaceWebviews(currentState.browserPagesByWorkspace, workspaceId)
      }

      set((s) => {
        const validWorktreeIds = s === currentState ? validWorktreeIdsForCleanup : validIdsFor(s)
        const restored = projectHydratedBrowserSession(s, session, validWorktreeIds)
        if (restored.remoteBrowserPageHandlesByPageId !== s.remoteBrowserPageHandlesByPageId) {
          markHydratedBrowserPageHandles(restored.remoteBrowserPageHandlesByPageId)
        }
        return restored
      })

      const state = get()
      // Seeded handles alone prove prior desktop hosting; attach is required for runtime to hand those pages back.
      void ensureBrowserClientHostsForRestoredPages(state)
      for (const [worktreeId, browserTabs] of Object.entries(state.browserTabsByWorktree)) {
        // Switch point: main's layout load gives a tabless record its tab; its frame draws it.
        if (MIO_LAYOUT_OWNER_IS_MAIN && !runtimeEnvironmentIdUnlessTwin(state, worktreeId)) {
          continue
        }
        const unifiedTabs = state.unifiedTabsByWorktree[worktreeId] ?? []
        let existingIds: Set<string> | undefined
        if (browserTabs.length > 1) {
          existingIds = new Set<string>()
          for (const tab of unifiedTabs) {
            if (tab.contentType === 'browser') {
              existingIds.add(tab.entityId)
            }
          }
        }
        for (const bt of browserTabs) {
          const exists = existingIds
            ? existingIds.has(bt.id)
            : unifiedTabs.some((tab) => tab.contentType === 'browser' && tab.entityId === bt.id)
          if (!exists) {
            state.createUnifiedTab(worktreeId, 'browser', {
              entityId: bt.id,
              label: bt.title,
              recordInteraction: false
            })
          }
        }
      }
    }
  }
}
