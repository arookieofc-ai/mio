import { buildRuntimeClientBrowserTabs } from './build-runtime-client-browser-tabs'
import { getBrowserHostLeaseRegistry } from '../../browser-host/leases/browser-host-lease-registry-instance'
import { runtimeBrowserEngineSessionTabs } from '../../browser/installation/runtime-browser-commands-factory'
import { projectHeadlessEngineBrowserTabs } from './headless-browser-tab-persisted-props'
import type { MioRuntimeWithStoredMobileSnapshotHasStalePreservedTab as BrowserOwnership } from '../../session-tabs/restoration/mobile-session-publication-preservation'
import { MioRuntimeWithTerminalSurfaceCloseMethods } from './terminal-surface-close-methods'
import type { RuntimeMobileSessionBrowserTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type {
  RuntimeMobileSessionTabsResult,
  RuntimeMobileSessionTabsSnapshot
} from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { getRuntimeBrowserPageRegistry } from '../../browser/client-pages/runtime-browser-page-registry'
import { holdAgentSessionInventory } from '../../session-tabs/inventory/structured-agent-session-inventory-hold'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { PtyControllerInventory } from '../../terminal/lifecycle/runtime-pty-controller-contract'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../shared/workspace/identity/floating-workspace-id'

export abstract class MioRuntimeWithBuildHeadlessMobileSessionBrowserTabs extends MioRuntimeWithTerminalSurfaceCloseMethods {
  protected abstract getRendererOwnedBrowserPageIds(
    ...args: Parameters<BrowserOwnership['getRendererOwnedBrowserPageIds']>
  ): ReturnType<BrowserOwnership['getRendererOwnedBrowserPageIds']>

  // Offscreen browser pages live outside renderer graphs; expose session rows or snapshots prune them and close fails with tab_not_found.
  protected buildHeadlessMobileSessionBrowserTabs(
    worktreeId: string
  ): RuntimeMobileSessionBrowserTab[] {
    const backend = this.offscreenBrowserBackend
    const rendererPageIds = this.getRendererOwnedBrowserPageIds(worktreeId)
    // Saved tabs whose page starts on first use are listed as running ones are.
    const serverTabs =
      backend && this.agentBrowserBridge?.tabList
        ? [
            ...this.agentBrowserBridge
              .tabList(worktreeId)
              .tabs.filter((tab) => backend.ownsTab(tab.browserPageId)),
            ...this.serveBrowserTabs.listUnstarted(worktreeId)
          ].filter((tab) => !rendererPageIds.has(tab.browserPageId))
        : []
    const publishedServerTabs = serverTabs.map((tab) => {
      const navigation = this.agentBrowserBridge?.getPageNavigationState?.(tab.browserPageId)
      const persistedProps = this.getPersistedUnifiedSessionTabProps(
        worktreeId,
        this.serveBrowserTabs.unifiedTabId(worktreeId, tab.browserPageId)
      )
      return {
        type: 'browser' as const,
        // Offscreen pages lack separate workspace identity; use page id like the server browserWorkspaceId fallback.
        id: tab.browserPageId,
        title: tab.title || tab.url || 'Browser',
        browserWorkspaceId: tab.browserPageId,
        browserPageId: tab.browserPageId,
        browserProfileId: tab.profileId ?? undefined,
        url: tab.url || 'about:blank',
        ...(typeof tab.httpStatus === 'number' && tab.httpStatus > 0
          ? { httpStatus: tab.httpStatus }
          : {}),
        loading: navigation?.loading ?? false,
        canGoBack: navigation?.canGoBack ?? false,
        canGoForward: navigation?.canGoForward ?? false,
        faviconUrl: this.agentBrowserBridge?.getRemoteTabFaviconUrl?.(tab.browserPageId) ?? null,
        loadError: tab.loadError ?? undefined,
        certificateFailure: tab.certificateFailure ?? undefined,
        ...(persistedProps ? { color: persistedProps.color } : {}),
        ...(persistedProps ? { isPinned: persistedProps.isPinned === true } : {}),
        isActive: tab.active === true
      }
    })
    const publishedEngineTabs =
      !backend && !this.hasAuthoritativeWindow()
        ? projectHeadlessEngineBrowserTabs(
            runtimeBrowserEngineSessionTabs(worktreeId),
            rendererPageIds,
            () => this.getWorkspaceSessionForWorktree(worktreeId),
            worktreeId
          )
        : []
    const publishedClientTabs = buildRuntimeClientBrowserTabs(
      getRuntimeBrowserPageRegistry(this).listPages(worktreeId),
      getBrowserHostLeaseRegistry(this)
    )
    return [...publishedServerTabs, ...publishedEngineTabs, ...publishedClientTabs]
  }

  protected getPersistedUnifiedSessionTabProps(
    worktreeId: string,
    tabId: string
  ): Pick<Tab, 'color' | 'isPinned'> | null {
    const tab =
      this.getWorkspaceSessionForWorktree(worktreeId)?.unifiedTabs?.[worktreeId]?.find(
        (candidate) => candidate.id === tabId || candidate.entityId === tabId
      ) ?? null
    return tab ? { color: tab.color, isPinned: tab.isPinned } : null
  }

  protected emitMobileSessionTabsSnapshot(snapshot: RuntimeMobileSessionTabsSnapshot): void {
    if (this.mobileSessionTabListeners.size === 0) {
      return
    }
    this.createMobileSessionTabsDelivery()(
      this.toMobileSessionTabsResult(snapshot),
      ++this.mobileSessionTabsChangeSequence
    )
  }

  /** Recompute this client's reconciliation holds and selection, setting and clearing flags so earlier frames or other clients cannot leak authority. */
  protected projectMobileSessionTabsForClient(
    result: RuntimeMobileSessionTabsResult,
    clientNavigationId?: string
  ): RuntimeMobileSessionTabsResult {
    return this.clientSessionTabSelections.project(
      this.withSessionTabsHolds(result, clientNavigationId),
      clientNavigationId
    )
  }

  protected withSessionTabsHolds(result: RuntimeMobileSessionTabsResult, navigationId?: string) {
    const held = this.clientHostedPageReconciliation.holdFor(result, navigationId, Date.now())
    return holdAgentSessionInventory(held, this.structuredAgentSessionInventoryUnverifiable)
  }

  protected async refreshMobileSessionPtyRecords(
    targetWorktreeId: string | null = null
  ): Promise<Set<string> | null> {
    const inventory = await this.refreshMobileSessionPtyInventory(targetWorktreeId)
    return inventory ? new Set(inventory.livePtyIds) : null
  }

  protected async refreshMobileSessionPtyInventory(
    targetWorktreeId: string | null = null
  ): Promise<PtyControllerInventory | null> {
    // Targeted mobile polls must not queue behind an aggregate census that may
    // be waiting on an unrelated SSH provider.
    if (targetWorktreeId !== null && targetWorktreeId !== FLOATING_TERMINAL_WORKTREE_ID) {
      return this.performMobileSessionPtyRecordsRefresh(targetWorktreeId)
    }
    if (targetWorktreeId !== FLOATING_TERMINAL_WORKTREE_ID) {
      // Fleet-wide refreshes share one aggregate controller inventory.
      const pending = this.pendingMobileSessionPtyAggregateInventoryRefresh
      if (pending) {
        return pending
      }
      // Coalesce reconnect exit bursts into one authoritative daemon inventory instead of one cross-generation RPC per stale tab.
      const refresh = this.performMobileSessionPtyRecordsRefresh(targetWorktreeId).finally(() => {
        if (this.pendingMobileSessionPtyAggregateInventoryRefresh === refresh) {
          this.pendingMobileSessionPtyAggregateInventoryRefresh = null
        }
      })
      this.pendingMobileSessionPtyAggregateInventoryRefresh = refresh
      return refresh
    }
    return await this.performMobileSessionPtyRecordsRefresh(targetWorktreeId)
  }
}
