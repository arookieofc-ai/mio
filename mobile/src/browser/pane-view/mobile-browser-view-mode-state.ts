import type { MobileBrowserViewMode } from '../screencast/browser-screencast-request-parameters'
import {
  addBoundedSetEntry,
  setBoundedMapEntry
} from '../../../../src/shared/collections/bounded-collection'

const BROWSER_VIEW_MODE_STATE_LIMIT = 40
const browserViewModeByPageKey = new Map<string, MobileBrowserViewMode>()
// Pages this phone opened; kept apart so they never evict a page's explicit choice.
const phoneOpenedPageKeys = new Set<string>()

export function getInitialMobileBrowserViewMode(
  worktreeId: string,
  browserPageId: string | null,
  url = 'about:blank'
): MobileBrowserViewMode {
  const pageKey = makeBrowserViewModePageKey(worktreeId, browserPageId)
  if (!pageKey) {
    return defaultMobileBrowserViewMode(url)
  }
  return (
    browserViewModeByPageKey.get(pageKey) ??
    (phoneOpenedPageKeys.has(pageKey) ? 'mobile' : defaultMobileBrowserViewMode(url))
  )
}

/** A page the phone opened is read on the phone, so it starts at phone width. */
export function markPhoneOpenedBrowserPage(worktreeId: string, browserPageId: string): void {
  const pageKey = makeBrowserViewModePageKey(worktreeId, browserPageId)
  if (!pageKey) {
    return
  }
  addBoundedSetEntry(phoneOpenedPageKeys, pageKey, BROWSER_VIEW_MODE_STATE_LIMIT)
}

export function unmarkPhoneOpenedBrowserPage(worktreeId: string, browserPageId: string): void {
  const pageKey = makeBrowserViewModePageKey(worktreeId, browserPageId)
  if (!pageKey) {
    return
  }
  phoneOpenedPageKeys.delete(pageKey)
}

function defaultMobileBrowserViewMode(url: string): MobileBrowserViewMode {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'file:' && /\.html?$/i.test(parsed.pathname) ? 'mobile' : 'web'
  } catch {
    return 'web'
  }
}

export function saveMobileBrowserViewMode(
  worktreeId: string,
  browserPageId: string | null,
  viewMode: MobileBrowserViewMode
): void {
  const pageKey = makeBrowserViewModePageKey(worktreeId, browserPageId)
  if (!pageKey) {
    return
  }
  setBoundedMapEntry(browserViewModeByPageKey, pageKey, viewMode, BROWSER_VIEW_MODE_STATE_LIMIT)
}

function makeBrowserViewModePageKey(
  worktreeId: string,
  browserPageId: string | null
): string | null {
  return browserPageId ? `${worktreeId}:${browserPageId}` : null
}
