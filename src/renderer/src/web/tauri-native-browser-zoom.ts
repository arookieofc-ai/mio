import type { BrowserPageSiteDisplay } from '../../../shared/browser/site-settings/browser-site-display'
import {
  browserPageZoomLevelToFactor,
  nextBrowserPageZoomLevel,
  type BrowserPageZoomCommand
} from '../../../shared/browser/site-settings/browser-page-zoom'
import { getTauriNativeBrowserPage, invokeBrowserPageCommand } from './tauri-native-browser-webview'

export function getTauriBrowserPageDisplay(browserPageId: string): BrowserPageSiteDisplay | null {
  const page = getTauriNativeBrowserPage(browserPageId)
  if (!page || page.destroyed) {
    return null
  }
  const url = URL.parse(page.url)
  const site = url && (url.protocol === 'https:' || url.protocol === 'http:') ? url.hostname : null
  return { site, zoomLevel: page.zoomLevel, siteHasZoom: page.zoomLevel !== 0, colorScheme: null }
}

export async function zoomTauriBrowserPage({
  browserPageId,
  direction
}: BrowserPageZoomCommand): Promise<BrowserPageSiteDisplay | null> {
  const page = getTauriNativeBrowserPage(browserPageId)
  if (!page || page.destroyed) {
    return null
  }
  const previous = page.zoomLevel
  const next = nextBrowserPageZoomLevel(previous, direction)
  page.zoomLevel = next
  try {
    const reset =
      direction === 'reset'
        ? invokeBrowserPageCommand(page, 'mio_browser_reset_pinch', { browserPageId }).catch(
            () => false
          )
        : undefined
    await Promise.all([
      reset,
      invokeBrowserPageCommand(page, 'mio_browser_set_zoom', {
        browserPageId,
        scaleFactor: browserPageZoomLevelToFactor(next)
      })
    ])
  } catch {
    if (page.zoomLevel === next) {
      page.zoomLevel = previous
    }
  }
  return page.destroyed ? null : getTauriBrowserPageDisplay(browserPageId)
}
