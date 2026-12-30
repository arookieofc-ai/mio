import type { PluginMarketplaceHostInstallPreview } from '../../../shared/desktop-api/api/plugins/plugin-host-api'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PluginImageCache } from '../media/plugin-image-cache'
import { cachePluginPreviewImages } from './plugin-marketplace-preview-images'
import { readPluginVmRecipeIdentities } from '../contributions/plugin-vm-recipe-identities'
import type { PluginVmRecipeIdentities } from '../../../shared/plugins/approval/plugin-update-access-growth'
import { pluginCatalogReleaseCompatibilityError } from '../../../shared/plugins/manifest/plugin-manifest-compatibility'
import { isQualifiedPluginKey } from '../../../shared/plugins/manifest/plugin-manifest'
import { getUserPluginsDir } from '../discovery/plugin-discovery'
import {
  readPluginRollbackVersion,
  readPluginRolledBackFromVersion
} from '../installation/plugin-rollback-candidate'
import { checkoutPluginGitSource } from '../installation/plugin-git-repository'
import {
  installPluginFromMarketplace,
  readPluginLockfile,
  rollbackInstalledPlugin,
  type PluginInstallResult
} from '../installation/plugin-install'
import { inspectPluginInstallTree } from '../installation/plugin-install-staging'
import type {
  PluginMarketplaceListing,
  PluginMarketplaceService
} from './plugin-marketplace-service'
import { isSamePluginSource } from '../../../shared/plugins/catalog/plugin-marketplace'
import { installedCatalogSource } from '../../../shared/plugins/catalog/plugin-installed-catalog'
import { installedCatalogMissingError } from '../installation/plugin-catalog-install-guard'
import {
  marketplaceInstallMoved,
  marketplaceInstallOf,
  trackMarketplaceReplacement,
  type MarketplaceInstall
} from './plugin-marketplace-install-origin'
import type {
  PluginLockEntry,
  PluginLockfile
} from '../../../shared/plugins/installation/plugin-install-lockfile'
import {
  pluginInstallKind,
  trackPluginInstalled,
  type PluginInstallTrigger
} from '../../telemetry/plugin-install-telemetry'
import type { PluginMarketplacePreviewIdentity } from './plugin-marketplace-install-preview-identity'

export type PluginMarketplaceInstallPreview = Omit<
  PluginMarketplaceHostInstallPreview,
  'accessGrowth'
> & {
  /** What each recipe file can run, read before the staging tree is deleted; null if unreadable. */
  vmRecipeIdentities?: PluginVmRecipeIdentities
}

/** `repositoryMoved`: this replaced an install that came from a different repository. */
export type PluginMarketplaceInstallResult = PluginInstallResult & { repositoryMoved?: true }

export class PluginMarketplaceInstaller {
  private readonly marketplace: PluginMarketplaceService
  private readonly userDataPath: string
  private readonly hostVersion: string
  private readonly blockedPluginReason: (pluginKey: string) => string | null
  private readonly imageCache: PluginImageCache | null
  private readonly revokeConsent: (pluginKey: string) => () => Promise<void>

  constructor(options: {
    marketplace: PluginMarketplaceService
    userDataPath: string
    hostVersion: string
    blockedPluginReason?: (pluginKey: string) => string | null
    imageCache?: PluginImageCache
    /** Drops the stored approval at once; the returned step applies it to running plugins. */
    revokeConsent: (pluginKey: string) => () => Promise<void>
  }) {
    this.imageCache = options.imageCache ?? null
    this.revokeConsent = options.revokeConsent
    this.marketplace = options.marketplace
    this.userDataPath = options.userDataPath
    this.hostVersion = options.hostVersion
    this.blockedPluginReason = options.blockedPluginReason ?? (() => null)
  }

  async preview(
    marketplaceSourceId: string,
    pluginKey: string
  ): Promise<PluginMarketplaceInstallPreview> {
    const listing = await this.requireListing(marketplaceSourceId, pluginKey)
    const incompatible = this.releaseCompatibilityError(listing)
    if (incompatible) {
      throw new Error(incompatible)
    }
    const stagingDirectory = await mkdtemp(join(tmpdir(), 'mio-plugin-marketplace-preview-'))
    try {
      const resolvedCommit = await checkoutPluginGitSource({
        url: listing.source.url,
        // Why: a pinned release names its commit; the listed ref is only what the author calls it.
        ref: listing.release?.commit ?? listing.source.ref,
        ...(listing.source.path ? { path: listing.source.path } : {}),
        destination: stagingDirectory,
        workingDirectory: tmpdir()
      })
      const inspection = await inspectPluginInstallTree({
        rootDir: stagingDirectory,
        hostVersion: this.hostVersion,
        identity: { pluginKey },
        ...(listing.release ? { release: { record: listing.release, resolvedCommit } } : {})
      })
      if (!inspection.ok) {
        throw new Error(inspection.error)
      }
      const images = await cachePluginPreviewImages(
        this.imageCache,
        stagingDirectory,
        inspection.manifest
      )
      const vmRecipeIdentities =
        inspection.manifest.contributes.vmRecipes.length > 0
          ? await readPluginVmRecipeIdentities(stagingDirectory, inspection.manifest)
          : undefined
      // Why every preview, not only updates: an install link to an installed plugin replaces it too.
      const moved = marketplaceInstallMoved(await this.readLockEntry(pluginKey), listing.source)
      return {
        marketplaceSourceId,
        marketplaceName: listing.marketplaceName,
        marketplaceOwner: listing.marketplaceOwner,
        marketplaceCommit: listing.marketplaceCommit,
        pluginKey,
        source: listing.source,
        resolvedCommit,
        contentHash: inspection.contentHash,
        consentFingerprint: inspection.consentFingerprint,
        manifest: inspection.manifest,
        official: listing.official,
        ...(listing.managedByTeams ? { managedByTeams: listing.managedByTeams } : {}),
        bundled: listing.bundled,
        ...(listing.blockedByKillList ? { blockedByKillList: listing.blockedByKillList } : {}),
        ...(images ? { images } : {}),
        ...(vmRecipeIdentities !== undefined ? { vmRecipeIdentities } : {}),
        ...(moved ? { repositoryMoved: true as const } : {})
      }
    } finally {
      await rm(stagingDirectory, { recursive: true, force: true })
    }
  }

  async install(
    preview: PluginMarketplacePreviewIdentity,
    options: {
      requireInstalled?: boolean
      requireMissing?: boolean
      expectedInstalledContentHash?: string
      trigger?: PluginInstallTrigger
      stillAllowed?: () => boolean
    } = {}
  ): Promise<PluginMarketplaceInstallResult> {
    const listing = await this.requireListing(preview.marketplaceSourceId, preview.pluginKey)
    const blockedReason =
      listing.blockedByKillList?.reason ?? this.blockedPluginReason(preview.pluginKey)
    if (blockedReason) {
      return {
        ok: false,
        error: listing.blockedByKillList?.team
          ? blockedReason
          : `plugin is blocked by Mio's safety list: ${blockedReason}`
      }
    }
    const incompatible = this.releaseCompatibilityError(listing)
    if (incompatible) {
      return { ok: false, error: incompatible }
    }
    // A newer catalog commit that still pins the previewed release did not change this plugin.
    if (
      listing.marketplaceCommit !== preview.marketplaceCommit &&
      (listing.release?.commit !== preview.resolvedCommit ||
        !isSamePluginSource(listing.source, preview.source))
    ) {
      return { ok: false, error: 'marketplace changed after preview; review the plugin again' }
    }
    const registeredCatalogs = await this.marketplace.listSources()
    const sourceState = registeredCatalogs.find(({ id }) => id === preview.marketplaceSourceId)
    if (!sourceState) {
      return { ok: false, error: 'marketplace source is no longer configured' }
    }
    const { source } = sourceState
    const replaced = trackMarketplaceReplacement(listing.source, () =>
      this.revokeConsent(preview.pluginKey)
    )
    let result: PluginInstallResult
    try {
      result = await installPluginFromMarketplace({
        pluginsDir: getUserPluginsDir(this.userDataPath),
        hostVersion: this.hostVersion,
        expectedPluginKey: preview.pluginKey,
        expectedResolvedCommit: preview.resolvedCommit,
        marketplace: {
          url: source.url,
          ref: source.ref,
          resolvedCommit: listing.marketplaceCommit
        },
        registeredCatalogs,
        plugin: {
          url: listing.source.url,
          ref: listing.source.ref,
          ...(listing.source.path ? { path: listing.source.path } : {})
        },
        ...(listing.release ? { release: listing.release } : {}),
        blockedPluginReason: (key) => {
          if (options.stillAllowed?.() === false || !this.marketplace.allowsSource(source)) {
            return 'The team plugin policy changed during installation.'
          }
          return this.blockedPluginReason(key)
        },
        ...(options.requireInstalled ? { requireInstalled: true } : {}),
        ...(options.requireMissing ? { requireMissing: true } : {}),
        ...(options.expectedInstalledContentHash
          ? { expectedInstalledContentHash: options.expectedInstalledContentHash }
          : {}),
        beforePublish: replaced.beforePublish
      })
    } finally {
      // Why outside the install queue: applying waits on the plugin service queue, which an
      // uninstall holds while it waits for the install queue. Why finally: an install that fails
      // or rejects after the drop must still stop what the dropped approval was running.
      await replaced.applyRevokedConsent?.()
    }
    if (result.ok) {
      trackPluginInstalled({
        marketplaceUrl: sourceState.source.url,
        plugin_key: result.pluginKey,
        version: result.version,
        kind: pluginInstallKind(replaced.version, result.version),
        trigger: options.trigger ?? 'catalog'
      })
    }
    return result.ok && replaced.repositoryMoved ? { ...result, repositoryMoved: true } : result
  }

  /** Why: one read lets a pass over every plugin skip a full lockfile recovery per plugin. */
  readInstallLockfile(): Promise<PluginLockfile> {
    return readPluginLockfile(getUserPluginsDir(this.userDataPath))
  }

  private async readLockEntry(pluginKey: string): Promise<PluginLockEntry | null> {
    return (await this.readInstallLockfile()).plugins[pluginKey] ?? null
  }

  /** The catalog an installed plugin came from, or null when it was not a marketplace install. */
  private async readMarketplaceInstall(
    pluginKey: string,
    lock?: PluginLockfile
  ): Promise<MarketplaceInstall | null> {
    return marketplaceInstallOf(
      lock ? (lock.plugins[pluginKey] ?? null) : await this.readLockEntry(pluginKey)
    )
  }

  async previewInstalledUpdate(pluginKey: string): Promise<PluginMarketplaceInstallPreview> {
    const installed = await this.readMarketplaceInstall(pluginKey)
    if (!installed) {
      throw new Error(`plugin ${pluginKey} was not installed from a marketplace`)
    }
    const sources = await this.marketplace.listSources()
    const source = installedCatalogSource(installed.marketplace, sources)
    if (!source) {
      throw new Error(installedCatalogMissingError(pluginKey, installed.marketplace, sources))
    }
    return this.preview(source.id, pluginKey)
  }

  /** The own-catalog listing an installed plugin may update from, read from caches only. */
  async findInstalledUpdateListing(
    pluginKey: string,
    lock?: PluginLockfile
  ): Promise<{
    listing: PluginMarketplaceListing
    officialCatalog: boolean
  } | null> {
    const from = (await this.readMarketplaceInstall(pluginKey, lock))?.marketplace
    const source = from && installedCatalogSource(from, await this.marketplace.listSources())
    const listing = source ? await this.marketplace.findPlugin(source.id, pluginKey) : null
    if (!listing) {
      return null
    }
    // Why: the user rolled back from this release; only a newer one installs unasked.
    if (
      listing.release &&
      (await readPluginRolledBackFromVersion(
        join(getUserPluginsDir(this.userDataPath), pluginKey)
      )) === listing.release.version
    ) {
      return null
    }
    return { listing, officialCatalog: source?.official === true }
  }

  /** What `rollback` would restore, read only when the UI asks. */
  async rollbackVersion(pluginKey: string): Promise<string | null> {
    return isQualifiedPluginKey(pluginKey)
      ? readPluginRollbackVersion(join(getUserPluginsDir(this.userDataPath), pluginKey))
      : null
  }

  async rollback(pluginKey: string): Promise<PluginInstallResult> {
    return rollbackInstalledPlugin({
      pluginsDir: getUserPluginsDir(this.userDataPath),
      pluginKey,
      hostVersion: this.hostVersion,
      blockedPluginReason: this.blockedPluginReason
    })
  }

  private releaseCompatibilityError(listing: PluginMarketplaceListing): string | null {
    const release = listing.release
    return release ? pluginCatalogReleaseCompatibilityError(release, this.hostVersion) : null
  }

  private async requireListing(
    marketplaceSourceId: string,
    pluginKey: string
  ): Promise<PluginMarketplaceListing> {
    const listing = await this.marketplace.findPlugin(marketplaceSourceId, pluginKey)
    if (!listing) {
      throw new Error(`plugin ${pluginKey} is not listed by marketplace ${marketplaceSourceId}`)
    }
    return listing
  }
}
