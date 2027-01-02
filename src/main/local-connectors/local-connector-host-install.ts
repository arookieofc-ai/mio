// Shared lazy host installer and cloud-flag switch watcher for local desktop connectors (Lark, Telegram).
import type { Bot } from '../../shared/bot-types'
import {
  installLocalConnectorHost,
  type InstalledLocalConnectorHost,
  type LocalConnectorHostService
} from '../connector-cloud/local-connector-host-lifecycle'
import { onTeamCapabilitiesInvalidated } from '../mio-profiles/cloud-auth/active-team-capabilities'
import type { LocalConnectorSource } from './admission'
import {
  createLazyLocalChatActions,
  registerLocalChatActions,
  type LocalChatActions
} from './chat-actions'

export function watchLocalConnectorSwitch(
  isEnabled: () => boolean,
  listener: (on: boolean) => void
): () => void {
  let on = isEnabled()
  return onTeamCapabilitiesInvalidated(() => {
    const next = isEnabled()
    if (next !== on) {
      on = next
      listener(on)
    }
  })
}

export function installManagedLocalConnectorHost<
  TService extends LocalConnectorHostService,
  TDeps extends {
    userDataPath: string
    getBots: () => readonly Bot[]
    onStateChanged?: () => void
    isEnabled?: () => boolean
    credentialStore?: { path: string }
  }
>(config: {
  source: LocalConnectorSource
  deps: TDeps
  defaultEnabled: () => boolean
  isEnabled?: () => boolean
  defaultCredentialPath: (userDataPath: string) => string
  endpointOverride?: string
  hasBotRecords: (bot: Bot) => boolean
  loadActions: () => Promise<LocalChatActions>
  createService: (deps: TDeps & { isEnabled: () => boolean }) => Promise<TService>
  onInstance: (service: TService | null) => void
  watchEnabled?: (
    isEnabled: () => boolean
  ) => ((listener: (on: boolean) => void) => () => void) | undefined
}): InstalledLocalConnectorHost<TService> {
  const isEnabled = config.isEnabled ?? config.deps.isEnabled ?? config.defaultEnabled
  const credentialFilePath = () =>
    config.deps.credentialStore?.path ?? config.defaultCredentialPath(config.deps.userDataPath)
  const unregisterActions = registerLocalChatActions(
    createLazyLocalChatActions(config.source, config.hasBotRecords, config.loadActions)
  )
  const installed = installLocalConnectorHost({
    tag: config.source,
    isEnabled,
    hasConfiguredRecords: () => config.deps.getBots().some(config.hasBotRecords),
    credentialFilePath,
    endpointOverride: config.endpointOverride,
    createService: () => config.createService({ ...config.deps, isEnabled }),
    onInstance: config.onInstance,
    onStateChanged: config.deps.onStateChanged,
    watchEnabled: config.watchEnabled?.(isEnabled)
  })
  return {
    ...installed,
    stop: () => {
      unregisterActions()
      installed.stop()
    }
  }
}
