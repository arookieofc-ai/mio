import type { PluginManifest } from '../../../../shared/plugins/manifest/plugin-manifest'
import type { ValidDiscoveredPlugin } from '../../discovery/plugin-discovery'

/** A plugin whose worker runs for as long as the plugin is enabled: hooks must answer at once,
 *  and status bar items are kept current by a worker no event ever wakes. */
export function pluginNeedsResidentWorker(manifest: PluginManifest): boolean {
  return (
    manifest.main !== undefined &&
    (manifest.contributes.hooks.length > 0 || manifest.contributes.statusBarItems.length > 0)
  )
}

/** What makes a plugin the one the person approved: a change means a new revision. */
export function pluginApprovedRevision(plugin: ValidDiscoveredPlugin): string {
  return [
    plugin.consentFingerprint,
    plugin.contentHash ?? '',
    plugin.devRevision ?? '',
    plugin.rootDir
  ].join('\n')
}
