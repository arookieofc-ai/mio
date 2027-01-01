// Lazy host installer for Feishu/Lark: loads zero service/WS modules and opens zero files until a Lark app is configured or setup starts.
import { botLarkApps } from '../../shared/bot-types'
import type { InstalledLocalConnectorHost } from '../connector-cloud/local-connector-host-lifecycle'
import { installManagedLocalConnectorHost } from '../local-connectors/local-connector-host-install'
import { defaultLarkCredentialStorePath } from './lark-credential-store'
import type { LarkHostService, LarkHostServiceDeps } from './lark-host-service'
export type { LarkHostService } from './lark-host-service'
import { larkConnectorOn, onLarkConnectorSwitched } from './lark-switch'

export type InstallLarkHostOptions = {
  deps: LarkHostServiceDeps
  onInstance: (service: LarkHostService | null) => void
  isEnabled?: () => boolean
  loadService?: () => Promise<{
    LarkHostService: new (deps: LarkHostServiceDeps) => LarkHostService
  }>
}

export type InstalledLarkHost = InstalledLocalConnectorHost<LarkHostService>

export function installLarkHost(options: InstallLarkHostOptions): InstalledLarkHost {
  const load = options.loadService ?? (() => import('./lark-host-service'))
  return installManagedLocalConnectorHost({
    source: 'lark',
    deps: options.deps,
    defaultEnabled: larkConnectorOn,
    isEnabled: options.isEnabled,
    defaultCredentialPath: defaultLarkCredentialStorePath,
    endpointOverride: options.deps.domainOverride,
    hasBotRecords: (bot) => botLarkApps(bot).length > 0,
    loadActions: () => import('./lark-actions').then((m) => m.larkChatActions),
    createService: async (deps) => new (await load()).LarkHostService(deps),
    onInstance: options.onInstance,
    // The off switch: sockets close when it flips off and come back when it flips on.
    watchEnabled: () => onLarkConnectorSwitched
  })
}
