import type { BotRowStatus } from '../../../src/shared/bots/bot-row-status'
import type { ConnectorCloudStatus } from '../../../src/shared/bots/connector-cloud-status'
import type { RpcResponse } from '../transport/rpc/rpc-wire-types'
import type { PhoneBot } from './host-bots-operations'

export type HostBotsEntry = {
  listedUpdatedAt: number
  source?: number
  installationId?: string | null
  epoch?: string
  bots: readonly PhoneBot[]
  hideBotCreated: boolean
  statusByBotId: ReadonlyMap<string, BotRowStatus>
  needsYou: Readonly<Record<string, number>>
  connectorStatus?: ConnectorCloudStatus
  threadReplies: boolean
}

export type PendingHostBotRead = {
  source: number
  readers: number
  flight?: { epoch: string; reply: Promise<RpcResponse> }
}
