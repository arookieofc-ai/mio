import { join } from 'node:path'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { Store } from '../../persistence/loading-store/store'
import type { BackendServiceCleanup } from '../../backend/service-composition'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { PluginConsentRequest } from '../../../shared/plugins/approval/plugin-consent-request'
import { PluginService } from '../../plugins/plugin-service'
import { getPluginsDataDir } from '../../plugins/discovery/plugin-discovery'
import { PluginImageCache } from '../../plugins/media/plugin-image-cache'
import { PluginMarketplaceService } from '../../plugins/catalog/plugin-marketplace-service'
import { PluginMarketplaceInstaller } from '../../plugins/catalog/plugin-marketplace-installer'
import { PluginStatusBarState } from '../../plugins/status-bar/plugin-status-bar-state'
import { setPluginServiceForRpc } from '../../runtime/rpc/methods/plugins/plugins'
import { setPluginInstallServicesForRpc } from '../../runtime/rpc/methods/plugins/plugin-install-methods'
import { setPluginHostUiServicesForRpc } from '../../runtime/rpc/methods/plugins/plugin-host-ui-methods'

function applyPluginConsentToStore(
  store: Store,
  pluginService: PluginService,
  request: PluginConsentRequest
): Promise<void> {
  const current = store.getSettings()
  const disabled = new Set(current.disabledPlugins ?? [])
  const consents = { ...current.pluginConsents }
  if (request.decision === 'approve') {
    consents[request.pluginKey] = request.reviewedFingerprint
    disabled.delete(request.pluginKey)
  } else {
    disabled.add(request.pluginKey)
  }
  store.updateSettings({
    disabledPlugins: [...disabled],
    pluginConsents: consents
  })
  return pluginService.reconcileActivationState()
}

function applyPluginEnablementToStore(
  store: Store,
  pluginService: PluginService,
  pluginKey: string,
  enabled: boolean
): Promise<void> {
  const current = store.getSettings()
  const disabled = new Set(current.disabledPlugins ?? [])
  if (enabled) {
    disabled.delete(pluginKey)
  } else {
    disabled.add(pluginKey)
  }
  store.updateSettings({ disabledPlugins: [...disabled] })
  return pluginService.reconcileActivationState()
}

export function installMiodPlugins(args: {
  runtime: MioRuntimeService
  store: Store
  registerCleanup: (cleanup: BackendServiceCleanup) => void
}): void {
  const { store, registerCleanup } = args
  const appEnv = getAppEnvironment()
  const userDataPath = appEnv.getPath('userData')
  const hostVersion = appEnv.getVersion()
  const pluginsDataDir = getPluginsDataDir(userDataPath)
  const statusBar = new PluginStatusBarState()
  const imageCache = new PluginImageCache(join(pluginsDataDir, 'image-cache'))

  const pluginService = new PluginService({
    userDataPath,
    hostVersion,
    isPluginSystemEnabled: () => store.getSettings().pluginSystemEnabled !== false,
    getDisabledPlugins: () => store.getSettings().disabledPlugins ?? [],
    getPluginConsents: () => store.getSettings().pluginConsents ?? {},
    getDevPluginPaths: () => store.getSettings().devPluginPaths ?? [],
    getKeybindings: () => store.getSettings().keybindings ?? {},
    statusBar
  })

  const marketplace = new PluginMarketplaceService({
    pluginsDataDir,
    hostVersion,
    imageCache
  })

  const installer = new PluginMarketplaceInstaller({
    marketplace,
    userDataPath,
    hostVersion,
    revokeConsent: (pluginKey) => {
      const current = store.getSettings()
      if (!Object.hasOwn(current.pluginConsents ?? {}, pluginKey)) {
        return () => Promise.resolve()
      }
      const consents = { ...current.pluginConsents }
      delete consents[pluginKey]
      store.updateSettings({ pluginConsents: consents })
      return () => pluginService.reconcileActivationState()
    }
  })

  const applyConsent = (request: PluginConsentRequest) =>
    applyPluginConsentToStore(store, pluginService, request)
  const applyEnablement = (pluginKey: string, enabled: boolean) =>
    applyPluginEnablementToStore(store, pluginService, pluginKey, enabled)

  setPluginServiceForRpc(pluginService, {
    applyConsent,
    applyEnablement,
    setDevPluginPaths: (paths) => {
      store.updateSettings({ devPluginPaths: paths })
    },
    setPluginSystemEnabled: (enabled) => {
      store.updateSettings({ pluginSystemEnabled: enabled })
    }
  })
  setPluginInstallServicesForRpc({
    pluginService,
    catalogs: { marketplace, installer },
    applyConsent,
    store
  })
  setPluginHostUiServicesForRpc({
    pluginService,
    marketplace,
    installer,
    statusBar,
    store,
    applyConsent
  })

  const unsubscribeSettings = store.onSettingsChanged((updates) => {
    if ('pluginSystemEnabled' in updates || 'devPluginPaths' in updates) {
      void pluginService.refresh().catch((error: unknown) => {
        console.warn('[miod-plugins] refresh after settings update failed:', error)
      })
    } else if ('disabledPlugins' in updates || 'pluginConsents' in updates) {
      void pluginService.reconcileActivationState().catch((error: unknown) => {
        console.warn('[miod-plugins] reconcile after settings update failed:', error)
      })
    }
  })

  void pluginService.initialize().catch((error: unknown) => {
    console.warn('[miod-plugins] initial plugin discovery failed:', error)
  })

  registerCleanup(async () => {
    unsubscribeSettings()
    setPluginHostUiServicesForRpc(null)
    setPluginInstallServicesForRpc(null)
    setPluginServiceForRpc(null)
    await pluginService.dispose()
  })
}
