import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store/index'
import { pairedServerMirrors } from '@/runtime/workspace-layout/frames/paired-server-workspace'
import {
  isTabPaneTreeHeld,
  onTabPaneTreeRedraw,
  requestTabPaneTreeRedraw
} from '@/runtime/workspace-layout/intents/layout-owner-pane-tree-holds'
import type { TerminalLayoutSnapshot } from '../../../../../../shared/workspace-layout/terminal-tab-types'
import { isHostAuthoritativeLayout } from '../reconciliation/terminal-live-layout-reconciliation'
import {
  detachMovedPane,
  reconcileMountedPanesToLayout
} from '../reconciliation/terminal-pane-frame-reconciliation'
import { collectLeafIds } from '../../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import { resolveTerminalLayoutActiveLeafId } from './terminal-layout-active-leaf'
import type { TerminalPaneMountedController } from '../../mounting/use-terminal-pane-lifecycle-stage'

function syncReconciledActiveLeafId(
  tabId: string,
  manager: NonNullable<TerminalPaneMountedController['terminalManager']>,
  setTabLayout: TerminalPaneMountedController['setTabLayout']
): void {
  const activeLeafId = manager.getActivePane()?.leafId ?? null
  const state = useAppStore.getState()
  const currentLayout = state.terminalLayoutsByTabId[tabId]
  if (!currentLayout || !activeLeafId || activeLeafId === currentLayout.activeLeafId) {
    return
  }
  const resolvedActiveLeafId = resolveTerminalLayoutActiveLeafId({
    root: currentLayout.root,
    activeLeafId,
    ptyIdsByLeafId: currentLayout.ptyIdsByLeafId
  })
  if (resolvedActiveLeafId !== currentLayout.activeLeafId) {
    setTabLayout(tabId, { ...currentLayout, activeLeafId: resolvedActiveLeafId })
  }
}

/** Local tabs follow main’s framed tree; paired tabs take its shape and ratios while host reconciliation adds and closes their panes. Pending local commands hold their tab until answered. */
export function useLayoutOwnerPaneTree(controller: TerminalPaneMountedController): void {
  const {
    closePaneLocally,
    expandedPaneIdRef,
    isolatedPaneKey,
    managerRef,
    paneTransportsRef,
    setTabLayout,
    terminalManager,
    persistLayoutSnapshot,
    restoredLayout,
    tabId,
    worktreeId
  } = controller
  const zoomed = restoredLayout.expandedLeafId != null || isolatedPaneKey !== null
  const wasZoomed = useRef(zoomed)
  const [redraws, setRedraws] = useState(0)
  useEffect(() => {
    // Collapsing writes the window's pre-zoom tree to the store; main's comes back from frames.
    if (wasZoomed.current && !zoomed) {
      requestTabPaneTreeRedraw(tabId)
    }
    wasZoomed.current = zoomed
  }, [zoomed, tabId])

  const reconcile = (layout: TerminalLayoutSnapshot): void => {
    const manager = managerRef.current
    if (!terminalManager || manager !== terminalManager || isTabPaneTreeHeld(tabId)) {
      return
    }
    const state = useAppStore.getState()
    // By host kind, as frames decide it: a paired-server tab may not have bound a remote PTY yet.
    const hostOwnsPanes =
      pairedServerMirrors(state)(worktreeId) ||
      isHostAuthoritativeLayout({
        isWebClient: isWebClientLocation(),
        ptyIdsByLeafId: layout.ptyIdsByLeafId
      })
    const isExpanded = expandedPaneIdRef.current !== null || zoomed
    // A moved live pane never sends an exit. Detach only if another tab owns that exact binding.
    const movedToAnotherTab = (paneId: number, leafId: string): boolean => {
      const ptyId = paneTransportsRef.current.get(paneId)?.getPtyId()
      return Boolean(
        ptyId &&
        state.tabsByWorktree[worktreeId]?.some(
          (tab) =>
            tab.id !== tabId &&
            state.terminalLayoutsByTabId[tab.id]?.ptyIdsByLeafId?.[leafId] === ptyId
        )
      )
    }
    if (hostOwnsPanes) {
      if (layout.root) {
        const shown = new Set(collectLeafIds(layout.root))
        for (const pane of manager.getPanes()) {
          if (!shown.has(pane.leafId) && movedToAnotherTab(pane.id, pane.leafId)) {
            detachMovedPane(manager, pane.id, layout)
          }
        }
      }
      if (layout.root && !isExpanded) {
        manager.applyLayoutGeometry(layout.root, true)
      }
      return
    }
    // Main already saved and framed this layout: suppress PaneManager layout write-backs during reconciliation.
    const changed = reconcileMountedPanesToLayout({
      tabId,
      manager,
      layout,
      movedToAnotherTab,
      closePane: (paneId, leafId, kind) => {
        if (kind === 'user') {
          closePaneLocally(paneId, leafId, 'user')
        } else {
          // An exited pane closes as the window's exit path closes it: no user-close clean-up.
          manager.closePane(paneId)
        }
      },
      isExpanded,
      isAttached: (paneId) => Boolean(paneTransportsRef.current.get(paneId)?.getPtyId())
    })
    if (changed) {
      syncReconciledActiveLeafId(tabId, manager, setTabLayout)
      persistLayoutSnapshot()
    }
  }

  useLayoutEffect(
    () =>
      onTabPaneTreeRedraw((redrawnTabId) => {
        if (redrawnTabId === tabId) {
          setRedraws((count) => count + 1)
        }
      }),
    [tabId]
  )
  // Before paint: a pane main's frame adds is drawn in the frame that brought it, not one later.
  useLayoutEffect(() => {
    reconcile(restoredLayout)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- closePaneLocally/persistLayoutSnapshot change with tab callbacks; re-reconciling on that would replay layout writes.
  }, [
    restoredLayout,
    redraws,
    zoomed,
    tabId,
    worktreeId,
    terminalManager,
    managerRef,
    expandedPaneIdRef
  ])
}
