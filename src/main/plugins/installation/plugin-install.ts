import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PLUGIN_MANIFEST_FILENAME,
  isQualifiedPluginKey,
  type PluginManifest
} from '../../../shared/plugins/manifest/plugin-manifest'
import {
  PLUGIN_COMMIT_PATTERN,
  pluginInstallSourceSchema,
  type PluginLockEntry
} from '../../../shared/plugins/installation/plugin-install-lockfile'
import type { PluginCatalogRelease } from '../../../shared/plugins/catalog/plugin-catalog-release'
import { readPluginLockfile } from './plugin-install-lockfile-store'
import { serializePluginMutation } from './plugin-mutation-queue'
import {
  inspectPluginInstallTree,
  installStagedPluginTree,
  type PluginInstallResult
} from './plugin-install-staging'
import { checkoutPluginGitSource } from './plugin-git-repository'
import { findPluginRollbackCandidate } from './plugin-rollback-candidate'
import { writePluginRolledBackFrom } from './plugin-current-pointer'
import { readPluginInstallProvenance } from './plugin-install-provenance'
import { publishPluginInstall } from './plugin-install-publication'
import { localPluginPublisher } from '../../../shared/plugins/installation/plugin-publisher-derivation'
import { splitQualifiedPluginKey } from '../../../shared/plugins/catalog/plugin-marketplace'
import { readPluginManifestText } from '../artifacts/plugin-manifest-file'
import { pluginCatalogTakeoverError, type RegisteredCatalogs } from './plugin-catalog-install-guard'

export type { PluginInstallResult } from './plugin-install-staging'

export { removeInstalledPlugin } from './plugin-removal'

export {
  PLUGIN_LOCKFILE_MAX_BYTES,
  pluginLockfilePath,
  readPluginLockfile
} from './plugin-install-lockfile-store'

// Use system Git credentials without install scripts; publish immutable trees atomically and retain one rollback.

export async function installPluginFromLocalPath(input: {
  pluginsDir: string
  sourcePath: string
  hostVersion: string
  blockedPluginReason?: (pluginKey: string) => string | null
}): Promise<PluginInstallResult> {
  return serializePluginMutation(input.pluginsDir, async () => {
    if (
      !(await access(join(input.sourcePath, PLUGIN_MANIFEST_FILENAME)).then(
        () => true,
        () => false
      ))
    ) {
      return { ok: false, error: `no ${PLUGIN_MANIFEST_FILENAME} found in ${input.sourcePath}` }
    }
    const reinstall = await installedPublisherFor(
      input.pluginsDir,
      (source) => source.kind === 'local-path' && source.path === input.sourcePath
    )
    return installStagedPluginTree({
      pluginsDir: input.pluginsDir,
      stagingDir: input.sourcePath,
      hostVersion: input.hostVersion,
      source: { kind: 'local-path', path: input.sourcePath },
      resolvedCommit: null,
      identity: {
        publisher: reinstall ?? localPluginPublisher(await declaredPublisher(input.sourcePath))
      },
      blockedPluginReason: input.blockedPluginReason
    })
  })
}

export async function installBundledPlugin(input: {
  pluginsDir: string
  sourcePath: string
  hostVersion: string
  expectedPluginKey: string
  blockedPluginReason?: (pluginKey: string) => string | null
}): Promise<PluginInstallResult> {
  return serializePluginMutation(input.pluginsDir, async () => {
    const locked = (await readPluginLockfile(input.pluginsDir)).plugins[input.expectedPluginKey]
    // Why inside the queue: a catalog install that just finished must not be downgraded.
    if (locked && locked.source.kind !== 'bundled') {
      return { ok: false, error: 'a catalog install of this plugin is kept' }
    }
    return installStagedPluginTree({
      pluginsDir: input.pluginsDir,
      stagingDir: input.sourcePath,
      hostVersion: input.hostVersion,
      source: { kind: 'bundled', bundleId: input.expectedPluginKey },
      resolvedCommit: null,
      identity: { pluginKey: input.expectedPluginKey },
      repairCorruptedVersion: true,
      blockedPluginReason: input.blockedPluginReason
    })
  })
}

export async function installPluginFromMarketplace(input: {
  pluginsDir: string
  hostVersion: string
  expectedPluginKey: string
  expectedResolvedCommit: string
  marketplace: { url: string; ref: string; resolvedCommit: string }
  /** Every configured catalog, so the takeover guard resolves the install's own catalog. */
  registeredCatalogs: RegisteredCatalogs
  plugin: { url: string; ref: string; path?: string }
  release?: PluginCatalogRelease
  blockedPluginReason?: (pluginKey: string) => string | null
  manifestError?: (manifest: PluginManifest) => string | null
  /** Only replace an install from this marketplace; set by auto-update so Remove wins a race. */
  requireInstalled?: boolean
  requireMissing?: boolean
  expectedInstalledContentHash?: string
  /**
   * Runs inside the serialized install queue only after guards/checkout/validation pass, before
   * publish. Must not wait on the plugin service queue: an uninstall holds it while waiting here.
   */
  beforePublish?: (priorEntry: PluginLockEntry | null) => Promise<void>
}): Promise<PluginInstallResult> {
  const source = pluginInstallSourceSchema.parse({
    kind: 'marketplace',
    marketplace: input.marketplace,
    plugin: input.plugin
  })
  if (!isQualifiedPluginKey(input.expectedPluginKey)) {
    return { ok: false, error: 'invalid marketplace plugin identity' }
  }
  if (!PLUGIN_COMMIT_PATTERN.test(input.expectedResolvedCommit)) {
    return { ok: false, error: 'invalid previewed plugin commit' }
  }
  const { beforePublish } = input
  return serializePluginMutation(input.pluginsDir, async () => {
    const entry = (await readPluginLockfile(input.pluginsDir)).plugins[input.expectedPluginKey]
    if (input.requireMissing && entry) {
      return { ok: false, error: 'plugin is already installed' }
    }
    if (
      input.expectedInstalledContentHash &&
      input.expectedInstalledContentHash !== entry?.contentHash
    ) {
      return { ok: false, error: 'plugin changed before its required release installed' }
    }
    // Why only the kind: the takeover guard below admits nothing but the install's own catalog.
    if (input.requireInstalled && entry?.source.kind !== 'marketplace') {
      return { ok: false, error: 'plugin was removed before its update installed' }
    }
    // Why: a second catalog listing the same id must never take over an install silently.
    const takeoverError = pluginCatalogTakeoverError(
      input.expectedPluginKey,
      entry?.source,
      input.marketplace,
      input.registeredCatalogs
    )
    if (takeoverError) {
      return { ok: false, error: takeoverError }
    }
    const stagingDir = await mkdtemp(join(tmpdir(), 'mio-plugin-marketplace-install-'))
    try {
      const resolvedCommit = await checkoutPluginGitSource({
        url: input.plugin.url,
        ref: input.release?.commit ?? input.plugin.ref,
        ...(input.plugin.path ? { path: input.plugin.path } : {}),
        destination: stagingDir,
        workingDirectory: tmpdir()
      })
      if (resolvedCommit !== input.expectedResolvedCommit) {
        return { ok: false, error: 'plugin source changed after preview; review the update again' }
      }
      return await installStagedPluginTree({
        pluginsDir: input.pluginsDir,
        stagingDir,
        hostVersion: input.hostVersion,
        source,
        resolvedCommit,
        identity: { pluginKey: input.expectedPluginKey },
        ...(input.release ? { release: input.release } : {}),
        blockedPluginReason: input.blockedPluginReason,
        manifestError: input.manifestError,
        ...(beforePublish ? { beforePublish: () => beforePublish(entry ?? null) } : {})
      })
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    } finally {
      await rm(stagingDir, { recursive: true, force: true })
    }
  })
}

/** Rollback restores prior content identity; enablement still requires consent for those exact bytes. */
export async function rollbackInstalledPlugin(input: {
  pluginsDir: string
  pluginKey: string
  hostVersion: string
  blockedPluginReason?: (pluginKey: string) => string | null
}): Promise<PluginInstallResult> {
  if (!isQualifiedPluginKey(input.pluginKey)) {
    return { ok: false, error: 'invalid qualified plugin key' }
  }
  const blockedReason = input.blockedPluginReason?.(input.pluginKey)
  if (blockedReason) {
    return { ok: false, error: `plugin is blocked by Mio's safety list: ${blockedReason}` }
  }
  return serializePluginMutation(input.pluginsDir, async () => {
    const pluginDir = join(input.pluginsDir, input.pluginKey)
    const candidate = await findPluginRollbackCandidate(pluginDir)
    if (!candidate.ok) {
      return candidate
    }
    const { contentHash } = candidate
    const provenance = await readPluginInstallProvenance(pluginDir, contentHash)
    if (
      !provenance ||
      provenance.pluginKey !== input.pluginKey ||
      provenance.contentHash !== contentHash
    ) {
      return { ok: false, error: 'rollback version has no valid install provenance' }
    }
    const inspection = await inspectPluginInstallTree({
      rootDir: join(pluginDir, contentHash),
      hostVersion: input.hostVersion,
      identity: { pluginKey: input.pluginKey }
    })
    if (!inspection.ok || inspection.contentHash !== contentHash) {
      return {
        ok: false,
        error: inspection.ok ? 'rollback version failed integrity verification' : inspection.error
      }
    }
    try {
      // Why before publish: a crash right after publishing must still hold this release back.
      await writePluginRolledBackFrom(pluginDir, candidate.currentContentHash)
      await publishPluginInstall({ pluginsDir: input.pluginsDir, pluginDir, entry: provenance })
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    return {
      ok: true,
      pluginKey: input.pluginKey,
      version: inspection.manifest.version,
      contentHash,
      consentFingerprint: provenance.consentFingerprint,
      resolvedCommit: provenance.resolvedCommit
    }
  })
}

/** Publisher of an existing install from the same source, so reinstalling keeps its key. */
export async function installedPublisherFor(
  pluginsDir: string,
  sameSource: (source: PluginLockEntry['source']) => boolean
): Promise<string | null> {
  const entries = Object.values((await readPluginLockfile(pluginsDir)).plugins)
  const entry = entries.find((candidate) => sameSource(candidate.source))
  return entry ? (splitQualifiedPluginKey(entry.pluginKey)?.publisher ?? null) : null
}

export async function declaredPublisher(rootDir: string): Promise<string | undefined> {
  try {
    const raw: unknown = JSON.parse(await readPluginManifestText(rootDir))
    const publisher =
      typeof raw === 'object' && raw !== null && 'publisher' in raw ? raw.publisher : undefined
    return typeof publisher === 'string' ? publisher : undefined
  } catch {
    // Why undefined: staging reports the unreadable manifest with its real error.
    return undefined
  }
}
