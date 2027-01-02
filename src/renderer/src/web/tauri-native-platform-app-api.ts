import type { PreloadApi } from '../../../shared/desktop-api/api-types'
import type { AppApi, PlatformApi } from '../../../shared/desktop-api/api/app-api'
import { createWebAppApi } from './preload-api/app/web-app-api'
import { callRuntimeResult } from './runtime/client/web-runtime-calls'
import {
  holdsStructuredAgentSessions,
  onStructuredAgentSessionsHeldChanged
} from './tauri-native-structured-session-signal'
import { getBrowserPlatform } from './preload-api/web-storage'
import type { MarkdownDocument } from '../../../shared/file-listing/file-document'
import type {
  WriteTerminalRenderDesyncEvidenceArgs,
  WriteTerminalRenderDesyncEvidenceResult
} from '../../../shared/terminal/diagnostics/terminal-render-desync-evidence'
import { invokeNative, invokePlugin, isTauriNativeHost } from './tauri-native-host'
import { translate } from '../i18n/i18n'
import { prepareAndInvokeAppRestart } from '../../../shared/desktop-api/renderer-restart-wiring'

type TauriNativePlatformInfo = Awaited<ReturnType<PlatformApi['get']>>
type TauriNativeAppIdentity = Awaited<ReturnType<AppApi['getIdentity']>>

async function readNativePlatformInfo(): Promise<TauriNativePlatformInfo> {
  return invokeNative<TauriNativePlatformInfo>('mio_platform_info')
}

function fallbackPlatformInfo(): TauriNativePlatformInfo {
  return {
    platform: getBrowserPlatform(),
    osRelease: '',
    arch: '',
    shell: '',
    displayServer: null,
    windowMaterial: 'off'
  }
}

let cachedNativePlatformInfo: TauriNativePlatformInfo | undefined
export function createTauriNativePlatformApi(): Partial<PlatformApi> {
  if (!isTauriNativeHost()) {
    return {}
  }
  void readNativePlatformInfo().then((info) => {
    cachedNativePlatformInfo = info
  })
  return {
    get: () => {
      cachedNativePlatformInfo ??= fallbackPlatformInfo()
      void readNativePlatformInfo().then((info) => {
        cachedNativePlatformInfo = info
      })
      return cachedNativePlatformInfo
    }
  }
}

export function createTauriNativePlatformNamespaceApi(): Pick<PreloadApi, 'platform'> {
  const api = createTauriNativePlatformApi()
  return {
    platform: {
      get: () => api.get?.() ?? fallbackPlatformInfo()
    }
  }
}

export function createTauriNativeAppApi(): Partial<AppApi> {
  if (!isTauriNativeHost()) {
    return {}
  }
  // Resolve the installed checkpoint lazily to preserve state before replacing the native owner.
  const awaitBeforeUnloadCheckpoint = (): Promise<void> =>
    window.api?.app?.awaitBeforeUnloadCheckpoint?.() ?? Promise.resolve()
  const invokeRestart = (): Promise<void> =>
    prepareAndInvokeAppRestart(
      window,
      () => invokeNative('mio_relaunch'),
      awaitBeforeUnloadCheckpoint
    )
  return {
    ...createWebAppApi().app,
    getIdentity: () => invokeNative<TauriNativeAppIdentity>('mio_app_identity'),
    // Why native: Settings shows the same elevation row as Electron. The
    // Rust command runs the same bundled launcher probe, so the web null
    // fallback only applies off the Tauri host.
    getWindowsAdministratorStatus: () =>
      invokeNative<boolean | null>('mio_get_windows_administrator_status'),
    // Why native: the tour surface resolves tile art against this base.
    // Rust answers the same /@fs dev and file:// packaged shapes as
    // Electron, so the web / fallback only applies off the Tauri host.
    getFeatureWallAssetBaseUrl: () => invokeNative<string>('mio_get_feature_wall_asset_base_url'),
    // Why miod: floating cwd, markdown directory and trust live in the owned runtime like
    // Electron main, so the web empty-string/null fallbacks only apply off the Tauri host.
    getFloatingTerminalCwd: (args) =>
      callRuntimeResult<string>('host.floating.getTerminalCwd', args ?? {}),
    getFloatingMarkdownDirectory: () =>
      callRuntimeResult<string>('host.floating.getMarkdownDirectory'),
    pickFloatingMarkdownDocument: async () => {
      const directory = await callRuntimeResult<string>('host.floating.getMarkdownDirectory')
      const picked = await invokePlugin<string | string[] | null>('dialog', 'open', {
        options: {
          title: translate(
            'auto.web.tauriNative.dialog.selectMarkdownDocument',
            'Select markdown document'
          ),
          defaultPath: directory,
          multiple: false,
          filters: [{ name: 'Markdown', extensions: ['md', 'mdx', 'markdown'] }]
        }
      })
      const filePath = Array.isArray(picked) ? picked[0] : picked
      if (!filePath) {
        return null
      }
      return callRuntimeResult<MarkdownDocument>('host.floating.resolveMarkdownDocument', {
        filePath,
        directory
      })
    },
    pickFloatingWorkspaceDirectory: async () => {
      const picked = await invokePlugin<string | string[] | null>('dialog', 'open', {
        options: {
          title: translate(
            'auto.web.tauriNative.dialog.selectFloatingWorkspaceDirectory',
            'Select floating workspace directory'
          ),
          directory: true,
          multiple: false
        }
      })
      const dirPath = Array.isArray(picked) ? picked[0] : picked
      if (!dirPath) {
        return null
      }
      await callRuntimeResult<void>('host.floating.trustDirectory', { dirPath })
      return dirPath
    },
    // Why native: the evidence lands in the app-owned profile like
    // Electron's userData write, so the web reject fallback only applies
    // off the Tauri host.
    writeTerminalRenderDesyncEvidence: (args: WriteTerminalRenderDesyncEvidenceArgs) =>
      invokeNative<WriteTerminalRenderDesyncEvidenceResult>(
        'mio_write_terminal_render_desync_evidence',
        { args }
      ),
    // Tauri owns a local miod runtime through the same RPC boundary as a
    // paired desktop. Query its durable inventory so existing Codex/Claude
    // chats are restored even when the new-chat preference is disabled.
    holdsStructuredAgentSessions,
    onStructuredAgentSessionsHeldChanged,
    // `reload` intentionally keeps the Rust process and sidecar alive. The
    // other two operations must replace the native owner, like Electron's
    // app.relaunch()/restart() do.
    reload: () =>
      prepareAndInvokeAppRestart(
        window,
        async () => window.location.reload(),
        awaitBeforeUnloadCheckpoint
      ),
    relaunch: invokeRestart,
    restart: invokeRestart,
    quit: () => invokeNative<void>('mio_quit'),
    // Why native: the elevation helper + UAC handoff live in the Rust owner
    // like Electron main, so the web desktop-app reject only applies off the
    // Tauri host.
    restartAsAdministrator: () => invokeNative<void>('mio_restart_as_administrator')
  }
}

export function createTauriNativeAppNamespaceApi(): Pick<PreloadApi, 'app'> {
  const api = createTauriNativeAppApi()
  const fallback = createWebAppApi().app
  if (!fallback) {
    throw new Error('The web app API fallback is unavailable.')
  }
  return {
    app: {
      ...fallback,
      getIdentity: api.getIdentity ?? fallback.getIdentity,
      getWindowsAdministratorStatus:
        api.getWindowsAdministratorStatus ?? fallback.getWindowsAdministratorStatus,
      getFeatureWallAssetBaseUrl:
        api.getFeatureWallAssetBaseUrl ?? fallback.getFeatureWallAssetBaseUrl,
      holdsStructuredAgentSessions:
        api.holdsStructuredAgentSessions ?? fallback.holdsStructuredAgentSessions,
      onStructuredAgentSessionsHeldChanged:
        api.onStructuredAgentSessionsHeldChanged ?? fallback.onStructuredAgentSessionsHeldChanged,
      getFloatingTerminalCwd: api.getFloatingTerminalCwd ?? fallback.getFloatingTerminalCwd,
      getFloatingMarkdownDirectory:
        api.getFloatingMarkdownDirectory ?? fallback.getFloatingMarkdownDirectory,
      pickFloatingMarkdownDocument:
        api.pickFloatingMarkdownDocument ?? fallback.pickFloatingMarkdownDocument,
      pickFloatingWorkspaceDirectory:
        api.pickFloatingWorkspaceDirectory ?? fallback.pickFloatingWorkspaceDirectory,
      writeTerminalRenderDesyncEvidence:
        api.writeTerminalRenderDesyncEvidence ?? fallback.writeTerminalRenderDesyncEvidence,
      reload: api.reload ?? fallback.reload,
      relaunch: api.relaunch ?? fallback.relaunch,
      restart: api.restart ?? fallback.restart,
      quit: api.quit ?? fallback.quit,
      restartAsAdministrator: api.restartAsAdministrator ?? fallback.restartAsAdministrator
    }
  }
}
