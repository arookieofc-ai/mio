import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isQualifiedPluginKey } from '../../plugins/frames/plugin-tab-key'
import { pluginPanelStateRequestSchema } from '../../plugins/declarative/plugin-declarative-panel-state'
import {
  catalogV2GitSourceSchema,
  pluginMarketplaceGitSourceSchema
} from '../../plugins/catalog/plugin-marketplace'

const pluginKeyParam = lazyZodSchema(() =>
  z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key')
)

export const PluginFrameThemeSchema = lazyZodObject(() => ({
  colorScheme: z.enum(['light', 'dark']),
  tokens: z.string()
}))

export const PluginAssetIdParams = lazyZodObject(() => ({
  id: z.string().min(1).max(256)
}))

export const PluginReadCustomEditorEntryParams = lazyZodObject(() => ({
  pluginKey: pluginKeyParam,
  editorId: z.string().min(1).max(128),
  theme: PluginFrameThemeSchema.optional()
}))

export const PluginReadNewFileTemplateParams = lazyZodObject(() => ({
  pluginKey: pluginKeyParam,
  newFileId: z.string().min(1).max(128)
}))

export const PluginPanelStateParams = pluginPanelStateRequestSchema

export const PluginPanelImageParams = lazyZodObject(() => ({
  sessionToken: z.string().min(1).max(256),
  path: z.string().min(1).max(1024)
}))

export const PluginKeyOnlyParams = lazyZodObject(() => ({
  pluginKey: pluginKeyParam
}))

export const PluginSetSettingParams = lazyZodObject(() => ({
  pluginKey: pluginKeyParam,
  key: z.string().min(1).max(256),
  value: z.unknown()
}))

export const PluginResolveGitSourceParams = lazyZodObject(() => ({
  url: z.string().trim().min(1).max(4096),
  ref: z.string().trim().min(1).max(512)
}))

export const PluginDirectInstallParams = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('local-path'),
      path: z
        .string()
        .min(1)
        .max(32 * 1024)
    }),
    z.object({
      kind: z.literal('git'),
      url: z.string().trim().min(1).max(4096),
      ref: z.string().trim().min(1).max(512),
      expectedCommit: z.string().trim().min(1).max(128).optional()
    })
  ])
)

export const PluginListMarketplacesParams = lazyZodSchema(() =>
  z
    .object({
      waitForRefresh: z.literal(true).optional()
    })
    .optional()
)

export const PluginAddMarketplaceParams = pluginMarketplaceGitSourceSchema

export const PluginRemoveMarketplaceParams = lazyZodObject(() => ({
  sourceId: z.string().min(1).max(256)
}))

export const PluginRefreshMarketplacesParams = lazyZodSchema(() =>
  z
    .object({
      sourceId: z.string().min(1).max(256).optional()
    })
    .optional()
)

export const PluginSuggestForFileTypeParams = lazyZodObject(() => ({
  fileType: z.string().min(1).max(128),
  purpose: z.enum(['open', 'editor']).optional()
}))

export const PluginPreviewMarketplaceParams = lazyZodObject(() => ({
  marketplaceSourceId: z.string().min(1).max(256),
  pluginKey: pluginKeyParam
}))

export const PluginInstallMarketplaceParams = lazyZodObject(() => ({
  marketplaceSourceId: z.string().min(1).max(256),
  marketplaceCommit: z.string().min(1).max(128),
  pluginKey: pluginKeyParam,
  resolvedCommit: z.string().min(1).max(128),
  source: catalogV2GitSourceSchema,
  enableIfData: z.literal(true).optional(),
  expectedFingerprint: z.string().min(1).max(256).optional(),
  fromInstallLink: z.literal(true).optional()
}))

export const PluginEditorSaveHookParams = lazyZodObject(() => ({
  workspaceId: z.string().nullable(),
  path: z
    .string()
    .min(1)
    .max(32 * 1024),
  languageId: z.string().max(128).optional(),
  text: z.string()
}))
