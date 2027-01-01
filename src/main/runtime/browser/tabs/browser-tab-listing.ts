import type { BrowserTabInfo } from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'

/** A browser tab as the tab bar shows it, whether or not its page has loaded. */
export type BrowserTabBarEntry = {
  browserPageId: string
  worktreeId: string
  active?: boolean
  title: string
  url: string
  loadError: BrowserTabInfo['loadError']
  certificateFailure: BrowserTabInfo['certificateFailure']
  profileId?: string | null
  profileLabel?: string | null
}

/**
 * The browser tabs of one worktree, or of every worktree, in tab-bar order. Read from the session
 * snapshot the renderer publishes on every tab change, which keeps restored tabs that never loaded.
 */
export function readBrowserTabBar(
  snapshots: ReadonlyMap<string, RuntimeMobileSessionTabsSnapshot>,
  worktreeId: string | undefined,
  ownsWorkspace: (worktreeId: string) => boolean
): BrowserTabBarEntry[] {
  const selected = worktreeId
    ? [snapshots.get(worktreeId)].filter((snapshot) => snapshot !== undefined)
    : [...snapshots.values()]
  const result: BrowserTabBarEntry[] = []
  const remaining: BrowserTabBarEntry[] = []
  for (const snapshot of selected) {
    // Mirrored workspaces belong to their server, which alone can recover their pages.
    if (!ownsWorkspace(snapshot.worktree)) {
      continue
    }
    const inventory = snapshot.browserPageInventory
    const savedById = inventory && new Map(inventory.map((page) => [page.browserPageId, page]))
    const listed = new Set<string>()
    for (const tab of snapshot.tabs) {
      if (tab.type !== 'browser' || !tab.browserPageId || tab.placement) {
        continue
      }
      const saved = savedById?.get(tab.browserPageId)
      if (inventory && !saved) {
        continue
      }
      listed.add(tab.browserPageId)
      result.push({
        browserPageId: tab.browserPageId,
        active: tab.id === snapshot.activeTabId,
        worktreeId: snapshot.worktree,
        title: saved?.title ?? tab.title,
        url: saved?.url ?? tab.url,
        loadError: saved ? saved.loadError : (tab.loadError ?? null),
        certificateFailure: saved ? saved.certificateFailure : (tab.certificateFailure ?? null),
        profileId: saved?.profileId ?? null
      })
    }
    for (const page of inventory ?? []) {
      if (!listed.has(page.browserPageId)) {
        remaining.push({
          browserPageId: page.browserPageId,
          worktreeId: snapshot.worktree,
          title: page.title,
          url: page.url,
          loadError: page.loadError,
          certificateFailure: page.certificateFailure,
          profileId: page.profileId
        })
      }
    }
  }
  return [...result, ...remaining]
}
