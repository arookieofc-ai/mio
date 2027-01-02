import type { RpcContext } from '../../core'
import type { PluginService } from '../../../../plugins/plugin-service'
import type { PluginMarketplaceService } from '../../../../plugins/catalog/plugin-marketplace-service'
import type { PluginMarketplaceInstaller } from '../../../../plugins/catalog/plugin-marketplace-installer'
import type { PluginStatusBarState } from '../../../../plugins/status-bar/plugin-status-bar-state'
import type { Store } from '../../../../persistence/loading-store/store'
import type { PluginConsentRequest } from '../../../../../shared/plugins/approval/plugin-consent-request'

export type PluginHostUiRpcServices = {
  pluginService: PluginService
  marketplace: PluginMarketplaceService
  installer: PluginMarketplaceInstaller
  statusBar: PluginStatusBarState
  store: Pick<Store, 'getSettings' | 'updateSettings'>
  applyConsent: (request: PluginConsentRequest) => Promise<void>
}

let hostUiServicesForRpc: PluginHostUiRpcServices | null = null

export function setPluginHostUiServicesForRpc(services: PluginHostUiRpcServices | null): void {
  hostUiServicesForRpc = services
}

export async function requireHostUiServices(): Promise<PluginHostUiRpcServices> {
  if (!hostUiServicesForRpc) {
    throw new Error('Plugin host UI services are not available on this runtime')
  }
  await hostUiServicesForRpc.pluginService.whenReady()
  return hostUiServicesForRpc
}

export function bindRpcPanelOwner(service: PluginService, context: RpcContext): string {
  const ownerKey = `runtime:${context.connectionId ?? context.clientId ?? 'local'}`
  service.panels.bindOwnerSignal(ownerKey, context.signal)
  return ownerKey
}
