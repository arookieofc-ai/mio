import { z } from 'zod'
import { defineStreamingMethod } from '../../core'
import { workspaceMethod } from '../method-by-permission'
import { requirePluginService } from './plugins'
import { bindRpcPanelOwner, requireHostUiServices } from './plugin-host-ui-context'
import { readPluginNewFileTemplate } from '../../../../plugins/artifacts/plugin-artifact-validation'
import {
  PluginAssetIdParams,
  PluginEditorSaveHookParams,
  PluginReadCustomEditorEntryParams,
  PluginReadNewFileTemplateParams
} from '../../../../../shared/rpc-contract/plugins/plugin-host-ui-params'
import { pluginHookWanted, runPluginHook } from '../../../../plugins/hooks/plugin-hook-dispatch'
import { lazyZodObject } from '../../../../../shared/schema/lazy-zod-schema'

const EditorSaveHookResultSchema = lazyZodObject(() => ({
  workspaceId: z.string().nullable(),
  path: z.string(),
  languageId: z.string().optional(),
  text: z.string()
}))

export const PLUGIN_CONTENT_PACK_METHODS = [
  workspaceMethod('plugins.listLanguagePacks', null, async () => {
    const service = requirePluginService()
    await service.whenReady()
    return service.contentPacks.languagePacks.list()
  }),
  workspaceMethod('plugins.listThemes', null, async () => {
    const service = requirePluginService()
    await service.whenReady()
    return service.contentPacks.themes.list()
  }),
  workspaceMethod('plugins.listTerminalThemes', null, async () => {
    const service = requirePluginService()
    await service.whenReady()
    return service.contentPacks.terminalThemes.list()
  }),
  workspaceMethod('plugins.listIconThemes', null, async () => {
    const service = requirePluginService()
    await service.whenReady()
    return service.contentPacks.iconThemes.list()
  }),
  workspaceMethod('plugins.loadIconTheme', PluginAssetIdParams, async (params) => {
    const service = requirePluginService()
    await service.whenReady()
    return service.contentPacks.iconThemes.load(params.id)
  }),
  workspaceMethod('plugins.listSyntaxes', null, async () => {
    const service = requirePluginService()
    await service.whenReady()
    return service.contentPacks.syntaxes.list()
  }),
  workspaceMethod('plugins.loadSyntax', PluginAssetIdParams, async (params) => {
    const service = requirePluginService()
    await service.whenReady()
    return service.contentPacks.syntaxes.load(params.id)
  }),
  workspaceMethod(
    'plugins.readCustomEditorEntry',
    PluginReadCustomEditorEntryParams,
    async (params, context) => {
      const service = requirePluginService()
      await service.whenReady()
      const ownerKey = bindRpcPanelOwner(service, context)
      const entry = await service.panels.openCustomEditor(
        ownerKey,
        params.pluginKey,
        params.editorId
      )
      if (context.signal?.aborted) {
        service.panels.revokeOwner(ownerKey)
        return null
      }
      return entry
    }
  ),
  workspaceMethod(
    'plugins.readNewFileTemplate',
    PluginReadNewFileTemplateParams,
    async (params) => {
      const service = requirePluginService()
      await service.whenReady()
      const plugin = service.findApprovedPlugin(params.pluginKey)
      const contribution = plugin?.manifest.contributes.newFiles.find(
        (item) => item.id === params.newFileId
      )
      if (!plugin || !contribution) {
        return null
      }
      return contribution.template === undefined
        ? ''
        : readPluginNewFileTemplate(plugin.rootDir, contribution.template)
    }
  ),
  workspaceMethod('plugins.statusBarState', null, async () => {
    const { statusBar } = await requireHostUiServices()
    return statusBar.snapshot()
  }),
  workspaceMethod('plugins.editorSaveHook', PluginEditorSaveHookParams, async (params) => {
    if (!pluginHookWanted('editor.save.before')) {
      return { kind: 'continue' as const, text: null }
    }
    try {
      const next = await runPluginHook('editor.save.before', EditorSaveHookResultSchema, params)
      return { kind: 'continue' as const, text: next.text === params.text ? null : next.text }
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'data' in error &&
        error.data &&
        typeof error.data === 'object'
      ) {
        const pluginKey =
          'pluginKey' in error.data && typeof error.data.pluginKey === 'string'
            ? error.data.pluginKey
            : 'unknown'
        const reason =
          'reason' in error.data && typeof error.data.reason === 'string'
            ? error.data.reason
            : 'denied by plugin'
        return { kind: 'deny' as const, pluginKey, reason }
      }
      return { kind: 'continue' as const, text: null }
    }
  }),
  defineStreamingMethod({
    name: 'plugins.subscribe',
    permission: 'workspace',
    params: null,
    handler: async (_params, ctx, emit) => {
      const { pluginService, statusBar } = await requireHostUiServices()
      await new Promise<void>((resolve) => {
        const unsubChanged = pluginService.onChanged((event) => emit({ type: 'changed', event }))
        const unsubStatusBar = statusBar.onChanged((overrides) =>
          emit({ type: 'statusBar', overrides })
        )
        const subscriptionId = `plugins-${ctx.connectionId ?? 'local'}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        ctx.runtime.registerSubscriptionCleanup(
          subscriptionId,
          () => {
            unsubChanged()
            unsubStatusBar()
            emit({ type: 'end' })
            resolve()
          },
          ctx.connectionId
        )
        emit({ type: 'ready', subscriptionId })
      })
    }
  })
]
