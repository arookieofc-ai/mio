import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import { requirePluginService } from './plugins'
import { requireHostUiServices } from './plugin-host-ui-context'
import { listPluginsForClients } from '../../../../plugins/discovery/plugin-client-list'
import { getUserPluginsDir } from '../../../../plugins/discovery/plugin-discovery'
import { resolvePluginGitSource } from '../../../../plugins/installation/plugin-git-ref-resolution'
import { installPluginFromLocalPath } from '../../../../plugins/installation/plugin-install'
import { stagePluginGitInstall } from '../../../../plugins/installation/plugin-staged-install'
import { uninstallInstalledPlugin } from '../../../../plugins/installation/plugin-uninstall'
import { enableIfDataPlugin } from '../../../../plugins/catalog/plugin-one-click-enable'
import {
  readApprovedPredecessor,
  readPreviewAccessGrowth
} from '../../../../plugins/catalog/plugin-update-approval'
import { readPluginManifestText } from '../../../../plugins/artifacts/plugin-manifest-file'
import { parsePluginManifest } from '../../../../../shared/plugins/manifest/plugin-manifest'
import type { PluginFileTypeHostSuggestion } from '../../../../../shared/desktop-api/api/plugins/plugin-host-api'
import {
  PluginAddMarketplaceParams,
  PluginDirectInstallParams,
  PluginInstallMarketplaceParams,
  PluginKeyOnlyParams,
  PluginListMarketplacesParams,
  PluginPreviewMarketplaceParams,
  PluginRefreshMarketplacesParams,
  PluginRemoveMarketplaceParams,
  PluginResolveGitSourceParams,
  PluginSuggestForFileTypeParams
} from '../../../../../shared/rpc-contract/plugins/plugin-host-ui-params'

export const PLUGIN_MARKETPLACE_RPC_METHODS = [
  hostAdminMethod('plugins.resolveGitSource', PluginResolveGitSourceParams, async (params) =>
    resolvePluginGitSource({ url: params.url, ref: params.ref })
  ),
  hostAdminMethod('plugins.installDirect', PluginDirectInstallParams, async (params) => {
    const { pluginService } = await requireHostUiServices()
    const pluginsDir = getUserPluginsDir(pluginService.options.userDataPath)
    const blockedPluginReason = (pluginKey: string): string | null =>
      pluginService.options.getPluginKillListEntry?.(pluginKey)?.reason ?? null
    if (params.kind === 'local-path') {
      const result = await installPluginFromLocalPath({
        pluginsDir,
        sourcePath: params.path,
        hostVersion: pluginService.options.hostVersion,
        blockedPluginReason
      })
      if (result.ok) {
        await pluginService.refresh()
      }
      return result
    }
    try {
      let commit = params.expectedCommit
      if (!commit) {
        const resolved = await resolvePluginGitSource({ url: params.url, ref: params.ref })
        if (!resolved.ok) {
          return {
            ok: false as const,
            error:
              resolved.reason === 'ref-not-found'
                ? `Git ref "${resolved.ref}" was not found.`
                : resolved.error
          }
        }
        commit = resolved.commit
      }
      const staged = await stagePluginGitInstall({
        pluginsDir,
        url: params.url,
        ref: params.ref,
        commit,
        hostVersion: pluginService.options.hostVersion,
        blockedPluginReason
      })
      try {
        const result = await staged.install()
        if (result.ok) {
          await pluginService.refresh()
        }
        return result
      } finally {
        await staged.dispose()
      }
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  }),
  workspaceMethod('plugins.listMarketplaces', PluginListMarketplacesParams, async () => {
    const { marketplace } = await requireHostUiServices()
    return marketplace.listSources()
  }),
  hostAdminMethod('plugins.addMarketplace', PluginAddMarketplaceParams, async (params) => {
    const { marketplace } = await requireHostUiServices()
    return marketplace.addSource(params)
  }),
  hostAdminMethod('plugins.removeMarketplace', PluginRemoveMarketplaceParams, async (params) => {
    const { marketplace } = await requireHostUiServices()
    return marketplace.removeSource(params.sourceId)
  }),
  hostAdminMethod(
    'plugins.refreshMarketplaces',
    PluginRefreshMarketplacesParams,
    async (params) => {
      const { marketplace } = await requireHostUiServices()
      if (params?.sourceId) {
        await marketplace.refreshSource(params.sourceId)
        return marketplace.listSources()
      }
      return marketplace.refreshAll()
    }
  ),
  workspaceMethod('plugins.listMarketplacePlugins', PluginListMarketplacesParams, async () => {
    const { marketplace } = await requireHostUiServices()
    return marketplace.listPlugins()
  }),
  workspaceMethod(
    'plugins.suggestForFileType',
    PluginSuggestForFileTypeParams,
    async (params): Promise<PluginFileTypeHostSuggestion | null> => {
      const { marketplace } = await requireHostUiServices()
      const listings = await marketplace.listCachedPlugins()
      const target = params.fileType.toLowerCase()
      for (const listing of listings) {
        if (listing.blockedByKillList) {
          continue
        }
        if (listing.categories.some((cat) => cat.toLowerCase() === target)) {
          return {
            marketplaceSourceId: listing.marketplaceSourceId,
            pluginKey: listing.pluginKey,
            fileType: params.fileType,
            ...(listing.name ? { name: listing.name } : {})
          }
        }
      }
      return null
    }
  ),
  hostAdminMethod(
    'plugins.previewMarketplacePlugin',
    PluginPreviewMarketplaceParams,
    async (params) => {
      const { installer } = await requireHostUiServices()
      return installer.preview(params.marketplaceSourceId, params.pluginKey)
    }
  ),
  hostAdminMethod(
    'plugins.installMarketplacePlugin',
    PluginInstallMarketplaceParams,
    async (params) => {
      const { pluginService, installer, applyConsent } = await requireHostUiServices()
      const result = await installer.install(
        {
          marketplaceSourceId: params.marketplaceSourceId,
          marketplaceCommit: params.marketplaceCommit,
          pluginKey: params.pluginKey,
          resolvedCommit: params.resolvedCommit,
          source: params.source
        },
        { trigger: params.fromInstallLink ? 'deep_link' : 'catalog' }
      )
      if (!result.ok) {
        return result
      }
      await pluginService.refresh()
      if (params.enableIfData) {
        const { needsReview } = await enableIfDataPlugin({
          pluginKey: result.pluginKey,
          installedFingerprint: result.consentFingerprint,
          expectedFingerprint: params.expectedFingerprint,
          findValidPlugin: (key) => pluginService.findValidPlugin(key),
          approve: (pluginKey, reviewedFingerprint) =>
            applyConsent({ pluginKey, reviewedFingerprint, decision: 'approve' })
        })
        return { ...result, needsReview }
      }
      return result
    }
  ),
  hostAdminMethod('plugins.previewMarketplaceUpdate', PluginKeyOnlyParams, async (params) => {
    const { pluginService, installer } = await requireHostUiServices()
    const preview = await installer.previewInstalledUpdate(params.pluginKey)
    const installed = readApprovedPredecessor(
      pluginService.options,
      pluginService.findValidPlugin(params.pluginKey)
    )
    if (!installed) {
      return preview
    }
    const accessGrowth = await readPreviewAccessGrowth(installed, preview)
    return { ...preview, accessGrowth }
  }),
  hostAdminMethod('plugins.rollbackMarketplacePlugin', PluginKeyOnlyParams, async (params) => {
    const { pluginService, installer } = await requireHostUiServices()
    const result = await installer.rollback(params.pluginKey)
    if (result.ok) {
      await pluginService.refresh()
    }
    return result
  }),
  workspaceMethod('plugins.getRollbackVersion', PluginKeyOnlyParams, async (params) => {
    const { installer } = await requireHostUiServices()
    return installer.rollbackVersion(params.pluginKey)
  }),
  workspaceMethod('plugins.getInstalledManifest', PluginKeyOnlyParams, async (params) => {
    const service = requirePluginService()
    await service.whenReady()
    const live = service.findValidPlugin(params.pluginKey)
    if (live) {
      return live.manifest
    }
    try {
      const text = await readPluginManifestText(
        `${getUserPluginsDir(service.options.userDataPath)}/${params.pluginKey}`
      )
      const parsed = parsePluginManifest(JSON.parse(text))
      return parsed.ok ? parsed.manifest : null
    } catch {
      return null
    }
  }),
  hostAdminMethod('plugins.remove', PluginKeyOnlyParams, async (params) => {
    const { pluginService, store } = await requireHostUiServices()
    await uninstallInstalledPlugin({
      pluginService,
      store,
      pluginKey: params.pluginKey
    })
    return listPluginsForClients(pluginService)
  })
]
