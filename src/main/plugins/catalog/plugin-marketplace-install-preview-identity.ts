import type { PluginMarketplaceInstallPreview } from './plugin-marketplace-installer'

export type PluginMarketplacePreviewIdentity = Pick<
  PluginMarketplaceInstallPreview,
  'marketplaceSourceId' | 'marketplaceCommit' | 'pluginKey' | 'resolvedCommit' | 'source'
>
