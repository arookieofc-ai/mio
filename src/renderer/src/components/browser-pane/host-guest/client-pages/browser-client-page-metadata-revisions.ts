import type { BrowserClientPageRendererIdentity } from '../../../../../../shared/browser/client-hosting/browser-client-page-renderer-protocol'
import type { BrowserClientRetainedRendererPage } from './browser-client-page-retained-state'

type KeptRevision = { browserPageId: string; pageHostGeneration: number; revision: number }

// The server takes only metadata newer than it has seen, so a remade page continues the count.
const keptRevisions = new Map<string, KeptRevision>()

function releaseOlderRevisions(browserPageId: string, pageHostGeneration: number): void {
  for (const [key, kept] of keptRevisions) {
    // Why: a newer generation replaces the page, so its older counts can never be taken again.
    if (kept.browserPageId === browserPageId && kept.pageHostGeneration < pageHostGeneration) {
      keptRevisions.delete(key)
    }
  }
}

export const browserClientPageMetadataRevisions = {
  take(
    identity: Pick<BrowserClientPageRendererIdentity, 'browserPageId' | 'pageHostGeneration'>,
    key: string
  ): number {
    releaseOlderRevisions(identity.browserPageId, identity.pageHostGeneration)
    const kept = keptRevisions.get(key)
    keptRevisions.delete(key)
    return kept?.revision ?? 0
  },
  /** Kept on every retirement: main can also re-park a page this window never freed, as after a failed reopen. */
  keep(page: BrowserClientRetainedRendererPage): void {
    const { browserPageId, pageHostGeneration } = page.identity
    releaseOlderRevisions(browserPageId, pageHostGeneration)
    const kept = keptRevisions.get(page.key)
    const revision = Math.max(page.metadataRevision, kept?.revision ?? 0)
    keptRevisions.set(page.key, { browserPageId, pageHostGeneration, revision })
  },
  clear: (): void => keptRevisions.clear()
}
