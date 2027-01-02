import type {
  PluginFileTypeHostSuggestion,
  PluginHostInstallResult,
  PluginHostLogLine,
  PluginMarketplaceHostInstallPreview,
  PluginMarketplaceHostListing,
  PluginMarketplaceHostSourceState,
  PluginsApi
} from '../../../../../shared/desktop-api/api/plugins/plugin-host-api'
import type { PluginHostListEntry } from '../../../../../shared/plugins/plugin-list-entry'
import type { PluginLanguagePackRegistration } from '../../../../../shared/plugins/artifacts/plugin-language-pack-artifact'
import type { PluginThemeRegistration } from '../../../../../shared/plugins/artifacts/plugin-theme-artifact'
import type { PluginTerminalThemeRegistration } from '../../../../../shared/plugins/artifacts/plugin-terminal-theme-artifact'
import type {
  PluginIconThemeMetadata,
  PluginIconThemeRegistration
} from '../../../../../shared/plugins/artifacts/plugin-icon-theme-artifact'
import type {
  PluginSyntaxMetadata,
  PluginSyntaxPayload
} from '../../../../../shared/plugins/artifacts/plugin-syntax-artifact'
import type { PluginFrameEntry } from '../../../../../shared/plugins/frames/plugin-frame-bridge'
import type { PluginHostCallOutcome } from '../../../../../shared/plugins/frames/plugin-protocol'
import type { PluginPanelStateResult } from '../../../../../shared/plugins/declarative/plugin-declarative-panel-state'
import type { PluginDeclaredSettingsSnapshot } from '../../../../../shared/plugins/contributions/plugin-settings-values'
import type { PluginGitSourceResolution } from '../../../../../shared/plugins/installation/plugin-git-resolution'
import type { PluginManifest } from '../../../../../shared/plugins/manifest/plugin-manifest'
import type { PluginStatusBarOverrides } from '../../../../../shared/plugins/contributions/plugin-status-bar-state'
import type { EditorSaveHookDecision } from '../../../../../shared/plugins/events/plugin-editor-save-hook'
import { isPluginContentSwitchedOff } from '../../../../../shared/plugins/plugin-system-settings'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { useAppStore } from '../../../store'
import { isTauriNativeHost } from '../../tauri-native-host'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { noopUnsubscribe } from '../web-storage'
import { createWebPluginsSubscription } from './web-plugins-subscription'

type AppStoreModule = { useAppStore: typeof useAppStore }
let appStoreModulePromise: Promise<AppStoreModule> | null = null

function loadAppStore(): Promise<AppStoreModule> {
  appStoreModulePromise ??= import('../../../store')
  return appStoreModulePromise
}

function githubThemesEnabled(settings: GlobalSettings | null | undefined): boolean {
  return !isPluginContentSwitchedOff(
    settings ?? undefined,
    'plugin:stablyai.mio-github-vscode-theme/github-dark-default'
  )
}

async function areGithubThemesEnabled(): Promise<boolean> {
  const { useAppStore } = await loadAppStore()
  return githubThemesEnabled(useAppStore.getState().settings ?? window.api.settings.getSync())
}

function mergeById<T extends { id: string }>(primary: T[], fallback: T[]): T[] {
  if (fallback.length === 0) {
    return primary
  }
  const seen = new Set(primary.map((item) => item.id))
  return [...primary, ...fallback.filter((item) => !seen.has(item.id))]
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

export function createWebPluginsApi(): PluginsApi {
  const sub = createWebPluginsSubscription()
  const callPluginRpc = <T>(method: string, params?: unknown, timeoutMs = 30_000): Promise<T> =>
    callRuntimeResult<T>(method, params, timeoutMs)

  return {
    list: () => callPluginRpc<PluginHostListEntry[]>('plugins.list').catch(() => []),
    listLanguagePacks: () =>
      callPluginRpc<PluginLanguagePackRegistration[]>('plugins.listLanguagePacks').catch(() => []),
    listThemes: async () => {
      const fromRuntime = await callPluginRpc<PluginThemeRegistration[]>(
        'plugins.listThemes'
      ).catch(() => [])
      if (!isTauriNativeHost() || !(await areGithubThemesEnabled())) {
        return fromRuntime
      }
      return mergeById(fromRuntime, (await import('../../tauri-github-themes')).appThemes)
    },
    listTerminalThemes: async () => {
      const fromRuntime = await callPluginRpc<PluginTerminalThemeRegistration[]>(
        'plugins.listTerminalThemes'
      ).catch(() => [])
      if (!isTauriNativeHost() || !(await areGithubThemesEnabled())) {
        return fromRuntime
      }
      return mergeById(fromRuntime, (await import('../../tauri-github-themes')).terminalThemes)
    },
    listIconThemes: () =>
      callPluginRpc<PluginIconThemeMetadata[]>('plugins.listIconThemes').catch(() => []),
    loadIconTheme: (id) =>
      callPluginRpc<PluginIconThemeRegistration | null>('plugins.loadIconTheme', { id }).catch(
        () => null
      ),
    listSyntaxes: () =>
      callPluginRpc<PluginSyntaxMetadata[]>('plugins.listSyntaxes').catch(() => []),
    loadSyntax: (id) =>
      callPluginRpc<PluginSyntaxPayload | null>('plugins.loadSyntax', { id }).catch(() => null),
    consent: (args) => callPluginRpc<PluginHostListEntry[]>('plugins.consent', args),
    setEnabled: (args) => callPluginRpc<PluginHostListEntry[]>('plugins.setEnabled', args),
    readPanelEntry: (args) =>
      callPluginRpc<PluginFrameEntry | null>('plugins.readPanelEntry', args),
    readCustomEditorEntry: (args) =>
      callPluginRpc<PluginFrameEntry | null>('plugins.readCustomEditorEntry', args),
    readNewFileTemplate: (args) =>
      callPluginRpc<string | null>('plugins.readNewFileTemplate', args),
    invokeCommand: (args) =>
      callPluginRpc<unknown>('plugins.invokeCommand', args, args.timeoutMs ?? 30_000),
    panelAction: async (args) =>
      (await callPluginRpc<{ outcome: PluginHostCallOutcome }>('plugins.panelAction', args))
        .outcome,
    panelState: (args) => callPluginRpc<PluginPanelStateResult>('plugins.panelState', args),
    subscribePanelPush: () => noopUnsubscribe,
    getSettings: (args) =>
      callPluginRpc<PluginDeclaredSettingsSnapshot | null>('plugins.getSettings', args).catch(
        () => null
      ),
    setSetting: (args) =>
      callPluginRpc<{ ok: true } | { ok: false; error: string }>('plugins.setSetting', args),
    panelImage: async (args) => {
      const result = await callPluginRpc<{ contentType: string; bytesBase64: string } | null>(
        'plugins.panelImage',
        args
      ).catch(() => null)
      return result
        ? { contentType: result.contentType, bytes: decodeBase64Bytes(result.bytesBase64) }
        : null
    },
    resolveGitSource: (args) =>
      callPluginRpc<PluginGitSourceResolution>('plugins.resolveGitSource', args, 60_000),
    install: (source) =>
      callPluginRpc<PluginHostInstallResult>('plugins.installDirect', source, 120_000),
    listMarketplaces: (args) =>
      callPluginRpc<PluginMarketplaceHostSourceState[]>(
        'plugins.listMarketplaces',
        args,
        60_000
      ).catch(() => []),
    addMarketplace: (source) =>
      callPluginRpc<PluginMarketplaceHostSourceState>('plugins.addMarketplace', source, 60_000),
    removeMarketplace: (args) =>
      callPluginRpc<PluginMarketplaceHostSourceState[]>('plugins.removeMarketplace', args),
    refreshMarketplaces: (args) =>
      callPluginRpc<PluginMarketplaceHostSourceState[]>(
        'plugins.refreshMarketplaces',
        args ?? {},
        60_000
      ),
    listMarketplacePlugins: (args) =>
      callPluginRpc<PluginMarketplaceHostListing[]>(
        'plugins.listMarketplacePlugins',
        args,
        60_000
      ).catch(() => []),
    suggestForFileType: (fileType, purpose) =>
      callPluginRpc<PluginFileTypeHostSuggestion | null>('plugins.suggestForFileType', {
        fileType,
        ...(purpose ? { purpose } : {})
      }).catch(() => null),
    previewMarketplacePlugin: (args) =>
      callPluginRpc<PluginMarketplaceHostInstallPreview>(
        'plugins.previewMarketplacePlugin',
        args,
        120_000
      ),
    installMarketplacePlugin: (preview) =>
      callPluginRpc<PluginHostInstallResult>('plugins.installMarketplacePlugin', preview, 120_000),
    previewMarketplaceUpdate: (args) =>
      callPluginRpc<PluginMarketplaceHostInstallPreview>(
        'plugins.previewMarketplaceUpdate',
        args,
        120_000
      ),
    rollbackMarketplacePlugin: (args) =>
      callPluginRpc<PluginHostInstallResult>('plugins.rollbackMarketplacePlugin', args, 60_000),
    getRollbackVersion: (args) =>
      callPluginRpc<string | null>('plugins.getRollbackVersion', args).catch(() => null),
    getInstalledManifest: (args) =>
      callPluginRpc<PluginManifest | null>('plugins.getInstalledManifest', args).catch(() => null),
    remove: (args) => callPluginRpc<PluginHostListEntry[]>('plugins.remove', args),
    getLogs: async (args) =>
      (
        await callPluginRpc<{ lines: PluginHostLogLine[] }>('plugins.getLogs', args).catch(() => ({
          lines: []
        }))
      ).lines,
    refresh: () => callPluginRpc<PluginHostListEntry[]>('plugins.refresh'),
    onChanged: (listener) => {
      const unsubRpc = sub.addChangeListener(listener)
      let disposed = false
      let unsubscribeStore: (() => void) | null = null
      if (isTauriNativeHost()) {
        void loadAppStore()
          .then(({ useAppStore }) => {
            if (disposed) {
              return
            }
            unsubscribeStore = useAppStore.subscribe((state, previous) => {
              if (
                state.settings !== previous.settings &&
                githubThemesEnabled(state.settings) !== githubThemesEnabled(previous.settings)
              ) {
                listener({ contentPacksChanged: true })
              }
            })
          })
          .catch(() => {})
      }
      return () => {
        disposed = true
        unsubRpc()
        unsubscribeStore?.()
        unsubscribeStore = null
      }
    },
    getAutoUpdateState: () => Promise.resolve({ updated: {}, needsReview: {} }),
    takeUpdateReviewNotices: () => Promise.resolve([]),
    getInstallCounts: () => Promise.resolve({}),
    onInstallCountsChanged: () => noopUnsubscribe,
    onAutoUpdateChanged: () => noopUnsubscribe,
    statusBarState: () =>
      callPluginRpc<PluginStatusBarOverrides>('plugins.statusBarState').catch(() => ({})),
    editorSaveHook: (event) =>
      callPluginRpc<EditorSaveHookDecision>('plugins.editorSaveHook', event).catch(() => ({
        kind: 'continue',
        text: null
      })),
    onStatusBarChanged: (listener) => sub.addStatusBarListener(listener)
  }
}
