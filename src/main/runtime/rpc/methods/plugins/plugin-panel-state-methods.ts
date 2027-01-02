import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import { requirePluginService } from './plugins'
import { bindRpcPanelOwner } from './plugin-host-ui-context'
import { getPluginsDataDir } from '../../../../plugins/discovery/plugin-discovery'
import { PluginKvStore } from '../../../../plugins/storage/plugin-storage-store'
import { pluginSettingDefaults } from '../../../../../shared/plugins/contributions/plugin-settings-values'
import { pluginSettingValueIssue } from '../../../../../shared/plugins/contributions/plugin-settings-contribution'
import type { PluginJsonValue } from '../../../../../shared/plugins/workers/plugin-host-api-storage-schemas'
import {
  pluginDeclarativeStoredValueSchema,
  type PluginDeclarativeStoredValue
} from '../../../../../shared/plugins/declarative/plugin-declarative-messages'
import { resolveContainedPluginArtifact } from '../../../../plugins/artifacts/plugin-contained-artifact'
import {
  PLUGIN_IMAGE_MIME,
  readPluginImageHeader
} from '../../../../../shared/plugins/images/plugin-image-format'
import {
  PluginKeyOnlyParams,
  PluginPanelImageParams,
  PluginPanelStateParams,
  PluginSetSettingParams
} from '../../../../../shared/rpc-contract/plugins/plugin-host-ui-params'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'

const MAX_PANEL_IMAGE_BYTES = 2 * 1024 * 1024
const PluginJsonSchema = lazyZodSchema(() => z.json())
const StoredBucketSchema = lazyZodSchema(() =>
  z.record(z.string(), pluginDeclarativeStoredValueSchema)
)
const JsonBucketSchema = lazyZodSchema(() => z.record(z.string(), PluginJsonSchema))

function readStoredBucket(value: unknown): Record<string, PluginDeclarativeStoredValue> {
  const parsed = StoredBucketSchema.safeParse(value)
  return parsed.success ? parsed.data : {}
}

function readJsonBucket(value: unknown): Record<string, PluginJsonValue> {
  const parsed = JsonBucketSchema.safeParse(value)
  return parsed.success ? { ...parsed.data } : {}
}

function readNestedJsonRecord(value: unknown, key: string | null): Record<string, PluginJsonValue> {
  if (!key || !value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }
  const entry = Object.entries(value).find(([k]) => k === key)?.[1]
  return readJsonBucket(entry)
}

export const PLUGIN_PANEL_STATE_METHODS = [
  hostAdminMethod('plugins.panelState', PluginPanelStateParams, async (params, context) => {
    const service = requirePluginService()
    await service.whenReady()
    const ownerKey = bindRpcPanelOwner(service, context)
    const pluginKey = service.panels.componentsPanelPlugin(ownerKey, params.sessionToken)
    if (!pluginKey) {
      return { ok: false as const, error: 'invalid panel session' }
    }
    const store = new PluginKvStore(
      getPluginsDataDir(service.options.userDataPath),
      pluginKey,
      'panel-state.json'
    )
    const all = await store.getAll()
    if (params.op === 'read') {
      const workspaceEntry = readStoredBucket(
        readNestedJsonRecord(all.workspaces, params.workspace)
      )
      return {
        ok: true as const,
        state: { plugin: readStoredBucket(all.plugin), workspace: workspaceEntry }
      }
    }
    const pluginBucket = readJsonBucket(all.plugin)
    const workspacesBucket = readJsonBucket(all.workspaces)
    const wsKey = params.workspace
    const wsBucket = readNestedJsonRecord(all.workspaces, wsKey)
    for (const entry of params.entries) {
      const parsedVal = entry.value === null ? null : PluginJsonSchema.safeParse(entry.value)
      if (entry.scope === 'plugin') {
        if (parsedVal === null) {
          delete pluginBucket[entry.key]
        } else if (parsedVal.success) {
          pluginBucket[entry.key] = parsedVal.data
        }
      } else if (wsKey) {
        if (parsedVal === null) {
          delete wsBucket[entry.key]
        } else if (parsedVal.success) {
          wsBucket[entry.key] = parsedVal.data
        }
      }
    }
    const pluginWrite = await store.set('plugin', pluginBucket)
    if (!pluginWrite.ok) {
      return pluginWrite
    }
    if (wsKey) {
      workspacesBucket[wsKey] = wsBucket
      const wsWrite = await store.set('workspaces', workspacesBucket)
      if (!wsWrite.ok) {
        return wsWrite
      }
    }
    return { ok: true as const }
  }),
  workspaceMethod('plugins.panelImage', PluginPanelImageParams, async (params, context) => {
    const service = requirePluginService()
    await service.whenReady()
    const ownerKey = bindRpcPanelOwner(service, context)
    const rootDir = service.panels.componentsPanelRoot(ownerKey, params.sessionToken)
    if (!rootDir) {
      return null
    }
    try {
      const resolved = await resolveContainedPluginArtifact(
        rootDir,
        params.path,
        MAX_PANEL_IMAGE_BYTES
      )
      const bytes = await readFile(resolved)
      const header = readPluginImageHeader(bytes)
      if (typeof header === 'string') {
        return null
      }
      return {
        contentType: PLUGIN_IMAGE_MIME[header.format],
        bytesBase64: bytes.toString('base64')
      }
    } catch {
      return null
    }
  }),
  workspaceMethod('plugins.getSettings', PluginKeyOnlyParams, async (params) => {
    const service = requirePluginService()
    await service.whenReady()
    const plugin = service.findValidPlugin(params.pluginKey)
    const settings = plugin?.manifest.contributes.settings ?? []
    if (!plugin || settings.length === 0) {
      return null
    }
    const kv = new PluginKvStore(
      getPluginsDataDir(service.options.userDataPath),
      plugin.pluginKey,
      'settings.json'
    )
    const stored = await kv.getAll()
    const values: Record<string, PluginJsonValue> = { ...pluginSettingDefaults(settings) }
    for (const setting of settings) {
      if (Object.hasOwn(stored, setting.key)) {
        values[setting.key] = stored[setting.key]
      }
    }
    return { settings, values }
  }),
  hostAdminMethod('plugins.setSetting', PluginSetSettingParams, async (params) => {
    const service = requirePluginService()
    await service.whenReady()
    const plugin = service.findValidPlugin(params.pluginKey)
    const declaration = plugin?.manifest.contributes.settings.find(
      (item) => item.key === params.key
    )
    if (!plugin || !declaration) {
      return { ok: false as const, error: `unknown setting: ${params.key}` }
    }
    const kv = new PluginKvStore(
      getPluginsDataDir(service.options.userDataPath),
      plugin.pluginKey,
      'settings.json'
    )
    if (params.value === null) {
      await kv.delete(params.key)
      return { ok: true as const }
    }
    const issue = pluginSettingValueIssue(declaration, params.value)
    if (issue) {
      return { ok: false as const, error: issue }
    }
    const parsedVal = PluginJsonSchema.safeParse(params.value)
    if (!parsedVal.success) {
      return { ok: false as const, error: 'value is not JSON-serializable' }
    }
    return kv.set(params.key, parsedVal.data)
  })
]
