import { browserGuestActivity } from '@/components/browser-pane/host-guest/browser-guest-activity'
import {
  cachedBrowserGuestMetadata,
  issueBrowserGuestNavigation
} from '@/components/browser-pane/host-guest/metadata/browser-guest-metadata-cache'
import { webviewRegistry } from '@/components/browser-pane/host-guest/webview-registry'
import type { BrowserWebviewElement } from '../../../../../shared/desktop-api/browser-webview-element'
import type { BrowserLinkDestination } from './browser-link-destination'

type DocumentPreview = {
  webview: BrowserWebviewElement | null
  entryUrl?: string
  currentUrl: string
  reload: () => void
  failed: boolean
  ready: boolean
}

const documentPreviews = new Map<string, () => DocumentPreview>()

export function registerDocumentPreview(pageId: string, read: () => DocumentPreview): () => void {
  documentPreviews.set(pageId, read)
  return () => {
    if (documentPreviews.get(pageId) === read) {
      documentPreviews.delete(pageId)
    }
  }
}

function isEntryDocPreviewUrl(navigatedUrl: string, entryUrl: string): boolean {
  try {
    const navigated = new URL(navigatedUrl)
    const entry = new URL(entryUrl)
    return (
      navigated.protocol === entry.protocol &&
      navigated.host === entry.host &&
      navigated.pathname === entry.pathname
    )
  } catch {
    return false
  }
}

export function reopenFilePreview(
  pageId: string,
  resource: BrowserLinkDestination['resource']
): void {
  const guest = webviewRegistry.get(pageId)
  const activity = browserGuestActivity.get(pageId)
  // Edits and active browser work must veto a link-triggered reload.
  if (
    guest &&
    (activity?.webview !== guest ||
      activity.protection !== 'protected' ||
      activity.protectionReason !== 'url')
  ) {
    return
  }
  try {
    if (resource.kind === 'local-file' && guest) {
      const page = cachedBrowserGuestMetadata(guest)
      if (
        page?.browserPageId === pageId &&
        page.url === resource.url &&
        !page.loading &&
        !page.errorPage &&
        !page.loadError
      ) {
        issueBrowserGuestNavigation(guest, (view) => view.reloadIgnoringCache())
      }
    } else if (resource.kind === 'document') {
      const doc = documentPreviews.get(pageId)?.()
      if (!doc || doc.webview !== (guest ?? null)) {
        return
      }
      const showsLinkedPage =
        doc.ready &&
        doc.entryUrl !== undefined &&
        isEntryDocPreviewUrl(doc.currentUrl, doc.entryUrl)
      if (doc.failed || showsLinkedPage) {
        doc.reload()
      }
    }
  } catch {
    // The guest can detach during activation. Leave recovery to the pane.
  }
}
