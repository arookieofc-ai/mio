import type { BrowserWebviewElement } from '../../../../../shared/desktop-api/browser-webview-element'
import { issueBrowserGuestNavigation } from '../host-guest/metadata/browser-guest-metadata-cache'
import type { BrowserPage as BrowserPageState } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import '../../../../../shared/mio-profiles/constants'
import {
  normalizeBrowserNavigationUrl,
  normalizeExternalBrowserUrl,
  redactKagiSessionToken
} from '../../../../../shared/browser/navigation/browser-url'
import { isBlankBrowserUrl } from '@/lib/browser/palette/browser-palette-search'
import type { BrowserTabPageState } from './browser-page-types'

function canonicalFileUrlPath(filePath: string): string {
  return /^[A-Za-z]:[\\/]/.test(filePath) || /^[\\/]{2}/.test(filePath)
    ? filePath.replaceAll('/', '\\')
    : filePath
}

export function browserFileUrlToAbsolutePath(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'file:') {
      return null
    }
    const hostPrefix =
      parsed.hostname && parsed.hostname !== 'localhost' ? `//${parsed.hostname}` : ''
    const absolutePath = `${hostPrefix}${decodeURIComponent(parsed.pathname)}`
    return canonicalFileUrlPath(
      /^\/[A-Za-z]:\//.test(absolutePath) ? absolutePath.slice(1) : absolutePath
    )
  } catch {
    return null
  }
}

export function getLocalHtmlFilePathFromBrowserUrl(url: string): string | null {
  const filePath = browserFileUrlToAbsolutePath(url)
  return filePath && /\.html?$/i.test(filePath) ? filePath : null
}

/** A blank tab shows an empty bar, so typing never merges into placeholder text. */
export function toDisplayUrl(url: string): string {
  return isBlankBrowserUrl(url) ? '' : redactKagiSessionToken(url)
}

export { getBrowserDisplayTitle } from '../../../../../shared/browser/browser-display-title'

export function isChromiumErrorPage(url: string): boolean {
  return url.startsWith('chrome-error://')
}

export function getNotebookPathFromBrowserUrl(url: string): string | null {
  const filePath = browserFileUrlToAbsolutePath(url)
  return filePath?.toLowerCase().endsWith('.ipynb') ? filePath : null
}

export function getOpenableExternalUrl(currentUrl: string): string | null {
  return normalizeExternalBrowserUrl(redactKagiSessionToken(currentUrl))
}

export function retryBrowserTabLoad(
  webview: BrowserWebviewElement | null,
  browserTab: BrowserPageState,
  onUpdatePageState: (tabId: string, updates: BrowserTabPageState) => void
): void {
  if (!webview) {
    return
  }

  const retryUrl = normalizeBrowserNavigationUrl(
    browserTab.loadError?.validatedUrl ?? browserTab.url
  )
  if (!retryUrl) {
    return
  }

  // Why: after chrome-error://, reload() only refreshes the error page — force navigation back to the attempted URL; keep the failure visible until success.
  onUpdatePageState(browserTab.id, {
    loading: true,
    title: retryUrl
  })
  issueBrowserGuestNavigation(webview, () => {
    webview.src = retryUrl
  })
}
