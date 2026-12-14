import type {
  PluginInstallSource,
  PluginLockEntry
} from '../../../shared/plugins/installation/plugin-install-lockfile'
import { isSamePluginSource } from '../../../shared/plugins/catalog/plugin-marketplace'
import { marketplaceSourceId } from './plugin-marketplace-store'

type MarketplaceInstallSource = Extract<PluginInstallSource, { kind: 'marketplace' }>
export type MarketplaceInstall = {
  sourceId: string
  marketplace: MarketplaceInstallSource['marketplace']
  plugin: MarketplaceInstallSource['plugin']
}

/** The catalog a lock entry was installed from, or null when it was not a marketplace install. */
export function marketplaceInstallOf(entry: PluginLockEntry | null): MarketplaceInstall | null {
  if (entry?.source.kind !== 'marketplace') {
    return null
  }
  const { marketplace, plugin } = entry.source
  return {
    sourceId: marketplaceSourceId({ kind: 'git', url: marketplace.url, ref: marketplace.ref }),
    marketplace,
    plugin
  }
}

/** Whether a catalog source would replace a marketplace install that came from another repository. */
export function marketplaceInstallMoved(
  entry: PluginLockEntry | null,
  source: { url: string; path?: string }
): boolean {
  const installed = marketplaceInstallOf(entry)
  return installed !== null && !isSamePluginSource(installed.plugin, source)
}

export function trackMarketplaceReplacement(
  source: { url: string; path?: string },
  revokeConsent: () => () => Promise<void>
) {
  const replacement: {
    version: string | null
    repositoryMoved: boolean
    applyRevokedConsent?: () => Promise<void>
    beforePublish: (entry: PluginLockEntry | null) => Promise<void>
  } = {
    version: null,
    repositoryMoved: false,
    async beforePublish(entry) {
      replacement.version = entry?.version ?? null
      replacement.repositoryMoved = marketplaceInstallMoved(entry, source)
      if (replacement.repositoryMoved) {
        // The content fingerprint does not identify the repository.
        replacement.applyRevokedConsent = revokeConsent()
      }
    }
  }
  return replacement
}
