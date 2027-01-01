// Lazy host installer for Telegram: loads zero modules and opens zero files until configured or setup starts.
import { botTelegramBots } from '../../shared/bot-types'
import type { InstalledLocalConnectorHost } from '../connector-cloud/local-connector-host-lifecycle'
import { installManagedLocalConnectorHost } from '../local-connectors/local-connector-host-install'
import { defaultTelegramCredentialStorePath } from './telegram-credential-store'
import type { TelegramHostService } from './telegram-host-service'
import type { TelegramHostServiceDeps } from './telegram-host-service-types'
export type { TelegramHostService } from './telegram-host-service'
import { onTelegramConnectorSwitched, telegramConnectorOn } from './telegram-switch'

export type InstallTelegramHostOptions = {
  deps: TelegramHostServiceDeps
  onInstance: (service: TelegramHostService | null) => void
  isEnabled?: () => boolean
  loadService?: () => Promise<{
    TelegramHostService: new (deps: TelegramHostServiceDeps) => TelegramHostService
  }>
}

export type InstalledTelegramHost = InstalledLocalConnectorHost<TelegramHostService>

export function installTelegramHost(options: InstallTelegramHostOptions): InstalledTelegramHost {
  const load = options.loadService ?? (() => import('./telegram-host-service'))
  return installManagedLocalConnectorHost({
    source: 'telegram',
    deps: options.deps,
    defaultEnabled: telegramConnectorOn,
    isEnabled: options.isEnabled,
    defaultCredentialPath: defaultTelegramCredentialStorePath,
    endpointOverride: options.deps.apiBaseUrl,
    hasBotRecords: (bot) => botTelegramBots(bot).length > 0,
    loadActions: () => import('./telegram-actions').then((m) => m.telegramChatActions),
    createService: async (deps) => new (await load()).TelegramHostService(deps),
    onInstance: options.onInstance,
    // The off switch: pollers close when it flips off and come back when it flips on.
    watchEnabled: (isEnabled) =>
      isEnabled === telegramConnectorOn ? onTelegramConnectorSwitched : undefined
  })
}
