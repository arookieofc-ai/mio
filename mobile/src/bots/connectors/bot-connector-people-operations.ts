// Who can ask on each connector: the owner's Linear, GitHub, Feishu/Lark and Telegram links, and the
// people each service finds. All on the phone's bot allowlist; the host answers each as BotSlackResult.
import * as z from 'zod'
import {
  ConnectorGitHubState,
  ConnectorGitHubUsersResponse
} from '../../../../src/shared/connector-bot-github-contract'
import {
  ConnectorLinearMembersResponse,
  ConnectorLinearState
} from '../../../../src/shared/connector-bot-linear-contract'
import {
  LARK_GROUP_MSG_STATUSES,
  LARK_REGIONS
} from '../../../../src/shared/connector-bot-lark-contract'
import {
  ConnectorDiscordPeopleResponse,
  ConnectorDiscordState
} from '../../../../src/shared/connector-bot-discord-contract'
import { ConnectorBotSlackMembersResponse } from '../../../../src/shared/connector-bot-slack-contract'
import { TELEGRAM_POLL_STATES } from '../../../../src/shared/connector-bot-telegram-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

function connectorRead<
  Method extends
    | 'bots.linear.state'
    | 'bots.github.state'
    | 'bots.lark.state'
    | 'bots.telegram.state'
    | 'bots.slack.members'
    | 'bots.linear.members'
    | 'bots.github.users'
    | 'bots.discord.people'
    | 'bots.discord.state'
    | 'bots.telegram.people'
    | 'bots.lark.people',
  Value extends z.ZodType
>(method: Method, value: Value) {
  return bindDeferredRpcOperation(
    defineRpcOperation({
      name: method,
      method,
      acceptance: 'require-result-or-throw-message',
      barrier: 'after-caller-barrier',
      read: rpcResultVariant(
        method,
        z.union([
          z.looseObject({ ok: z.literal(true), value }),
          z.looseObject({ ok: z.literal(false), error: z.string() })
        ])
      )
    })
  )
}

// The shared contracts ship these states as types only; the phone reads them through loose schemas
// over the fields its rows show.
const ConnectorLarkAppStatusSchema = z.looseObject({
  appId: z.string(),
  region: z.enum(LARK_REGIONS),
  botId: z.string(),
  botName: z.string().optional(),
  tenantName: z.string().optional(),
  ownerOpenId: z.string().optional(),
  ownerName: z.string().optional(),
  groupMsgStatus: z.enum(LARK_GROUP_MSG_STATUSES).optional(),
  appEnabled: z.boolean().optional(),
  wsState: z.enum(['connecting', 'connected', 'reconnecting', 'disconnected', 'failed']),
  pairingCode: z.string().optional()
})

const ConnectorLarkStateSchema = z.looseObject({
  apps: z.array(ConnectorLarkAppStatusSchema)
})

const ConnectorTelegramBotStatusSchema = z.looseObject({
  telegramBotId: z.string(),
  botId: z.string(),
  botUsername: z.string(),
  botName: z.string().optional(),
  ownerTelegramUserId: z.string().optional(),
  ownerName: z.string().optional(),
  ownerUsername: z.string().optional(),
  pollState: z.enum(TELEGRAM_POLL_STATES),
  lastError: z.string().optional()
})

const ConnectorTelegramStateSchema = z.looseObject({
  bots: z.array(ConnectorTelegramBotStatusSchema)
})

export const linearStateRead = connectorRead('bots.linear.state', ConnectorLinearState)
export const gitHubStateRead = connectorRead('bots.github.state', ConnectorGitHubState)
export const larkStateRead = connectorRead('bots.lark.state', ConnectorLarkStateSchema)
export const telegramStateRead = connectorRead('bots.telegram.state', ConnectorTelegramStateSchema)
export const slackMembersRead = connectorRead(
  'bots.slack.members',
  ConnectorBotSlackMembersResponse
)
export const linearMembersRead = connectorRead(
  'bots.linear.members',
  ConnectorLinearMembersResponse
)
export const gitHubUsersRead = connectorRead('bots.github.users', ConnectorGitHubUsersResponse)

export const discordStateRead = connectorRead('bots.discord.state', ConnectorDiscordState)
export const discordPeopleRead = connectorRead(
  'bots.discord.people',
  ConnectorDiscordPeopleResponse
)
export const telegramPeopleRead = connectorRead(
  'bots.telegram.people',
  z.looseObject({
    people: z.array(
      z.looseObject({ userId: z.string(), name: z.string(), username: z.string().optional() })
    )
  })
)
export const larkPeopleRead = connectorRead(
  'bots.lark.people',
  z.looseObject({
    people: z.array(
      z.looseObject({
        openId: z.string(),
        name: z.string(),
        app: z.literal(true).optional().catch(undefined)
      })
    ),
    groups: z.array(z.looseObject({ chatId: z.string(), name: z.string() })).optional(),
    complete: z.boolean().optional()
  })
)
