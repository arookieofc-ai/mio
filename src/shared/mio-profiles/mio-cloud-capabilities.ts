import type { MioCloudTeamPolicy } from './mio-cloud-team-policy'

export type MioCloudCapabilityFlags = Record<string, boolean>

export type MioCloudCapabilities = {
  flags: MioCloudCapabilityFlags
  refreshedAt: number
  refreshedAtSource?: 'server' | 'fallback'
  receivedAt?: number
  teamPolicy?: MioCloudTeamPolicy
  /** The web console's https origin, as auth advertises it (its ticket URLs land there). */
  consoleOrigin?: string
}

/** Feishu/Lark connector off switch: on when absent, off for an account Mio Cloud sends false to. */
export const MIO_CLOUD_LARK_CONNECTOR_FLAG = 'bots.larkConnector'

/** Telegram connector off switch: on when absent, off for an account Mio Cloud sends false to. */
export const MIO_CLOUD_TELEGRAM_CONNECTOR_FLAG = 'bots.telegramConnector'
