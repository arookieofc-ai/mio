// `bots.slack.*`, `bots.linear.*`, `bots.github.*` and `bots.connect.*`: a host's Slack, Linear and
// GitHub setup, run as that host's own Mio account for whichever client asks.
import * as z from 'zod'
import { lazyZodObject, lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  SLACK_CONFIG_REFRESH_TOKEN_MAX_LENGTH,
  SLACK_CONFIG_REFRESH_TOKEN_PREFIX
} from '../connector-bot-slack-contract'
import { GITHUB_ID_PATTERN, GITHUB_LOGIN_PATTERN } from '../connector-bot-github-contract'
import { TELEGRAM_NUMERIC_ID_PATTERN } from '../connector-bot-telegram-contract'
import { LarkRegionSchema } from '../connector-bot-lark-contract'
import { CONNECTOR_CONNECT_SOURCES } from '../connectors/connector-cloud-contract'

const Id = lazyZodSchema(() => z.string().min(1).max(256))
const Query = lazyZodSchema(() => z.string().max(200))

export const BotSlackGrant = lazyZodObject(() => ({
  refreshToken: z
    .string()
    .trim()
    .startsWith(SLACK_CONFIG_REFRESH_TOKEN_PREFIX)
    .max(SLACK_CONFIG_REFRESH_TOKEN_MAX_LENGTH)
}))
export const BotSlackTeam = lazyZodObject(() => ({ teamId: Id }))
/** Without a team, the bot's first workspace (remove: every workspace). */
export const BotSlackBot = lazyZodObject(() => ({ botId: Id, teamId: Id.optional() }))
export const BotSlackSetUp = lazyZodObject(() => ({ botId: Id, teamId: Id }))
export const BotSlackMembers = lazyZodObject(() => ({
  botId: Id,
  query: Query,
  teamId: Id.optional()
}))
/** What messages typed at the bot's computer post as; `setupState` is the after-install pick's. */
export const BotSlackPostAs = lazyZodSchema(() =>
  z.union([
    z.object({
      botId: Id,
      teamId: Id,
      postAs: z.enum(['person', 'computer']),
      setupState: Id.optional()
    }),
    z.object({ botId: Id, teamId: Id, cancel: z.literal(true) })
  ])
)

export const BotLinearWorkspace = lazyZodObject(() => ({ workspaceId: Id }))
export const BotLinearMembers = lazyZodObject(() => ({ workspaceId: Id, query: Query }))
export const BotLinearDefaultBot = lazyZodObject(() => ({ workspaceId: Id, botId: Id.nullable() }))

export const BotGitHubUsers = lazyZodObject(() => ({ query: Query }))
/** `userId`: one of the account's linked GitHub users; none is the first (an older cloud has one). */
const GitHubUserId = lazyZodSchema(() => z.string().regex(GITHUB_ID_PATTERN).optional())
export const BotGitHubDefaultBot = lazyZodObject(() => ({
  botId: Id.nullable(),
  userId: GitHubUserId
}))
export const BotGitHubUnlink = lazyZodObject(() => ({ userId: GitHubUserId }))

const Source = lazyZodSchema(() => z.enum(CONNECTOR_CONNECT_SOURCES))
/** `switchAccount` is "Not you?", which lets the person pick another account. `addAccess` (GitHub):
 *  the trip adds access, for `workspace` if named; a host that has it answers `addAccess: true`. */
export const ConnectorConnectStart = lazyZodObject(() => ({
  source: Source,
  switchAccount: z.boolean(),
  addAccess: z.object({ workspace: z.string().regex(GITHUB_LOGIN_PATTERN).optional() }).optional()
}))
export const ConnectorConnectWait = lazyZodObject(() => ({ tripId: z.uuid() }))
export const ConnectorConnectCancel = lazyZodObject(() => ({ source: Source }))
/** The "Open Mio" fallback's result, from mio://<source>/link; the host checks its shape. */
export const ConnectorConnectRedeemParams = lazyZodObject(() => ({
  source: Source,
  result: z.string().max(512)
}))

export const BotLarkStartQr = lazyZodObject(() => ({ botId: Id, region: LarkRegionSchema }))
export const BotLarkQrSession = lazyZodObject(() => ({ sessionId: Id }))
export const BotLarkConnectManual = lazyZodObject(() => ({
  botId: Id,
  region: LarkRegionSchema,
  appId: z.string().trim().min(1).max(128),
  appSecret: z.string().trim().min(1).max(256),
  /** Update an existing app's secret in place; must match appId and its saved region. */
  replaceAppId: z.string().trim().min(1).max(128).optional()
}))
export const BotLarkAppId = lazyZodObject(() => ({ appId: Id }))
export const BotLarkPeople = lazyZodObject(() => ({ appId: Id, query: Query }))
export const BotLarkDisconnect = lazyZodObject(() => ({ botId: Id, appId: Id }))

const TelegramNumericId = lazyZodSchema(() => z.string().regex(TELEGRAM_NUMERIC_ID_PATTERN))
/** Bounded JPEG profile photo for new one-tap Telegram creation (fits paired 1 MB RPC frame). */
export const TELEGRAM_INITIAL_PHOTO_MAX_BYTES = 512 * 1024
export const TELEGRAM_INITIAL_PHOTO_MAX_BASE64_CHARS =
  Math.ceil(TELEGRAM_INITIAL_PHOTO_MAX_BYTES / 3) * 4

/** `replaceTelegramBotId`: Reconnect; that link and its people move to the new bot once it pairs. */
export const BotTelegramStartPairing = lazyZodObject(() => ({
  botId: Id,
  replaceTelegramBotId: TelegramNumericId.optional(),
  profilePhotoJpeg: z.string().min(1).max(TELEGRAM_INITIAL_PHOTO_MAX_BASE64_CHARS).optional()
}))
/** A pasted @BotFather token; it goes only to Telegram and this host's own credential store. */
export const BotTelegramConnectToken = lazyZodObject(() => ({
  botId: Id,
  token: z.string().trim().min(1).max(200),
  replaceTelegramBotId: TelegramNumericId.optional()
}))
export const BotTelegramPairingId = lazyZodObject(() => ({ pairingId: Id }))
export const BotTelegramId = lazyZodObject(() => ({ telegramBotId: TelegramNumericId }))
export const BotTelegramPeople = lazyZodObject(() => ({
  telegramBotId: TelegramNumericId,
  query: Query
}))
export const BotTelegramDisconnect = lazyZodObject(() => ({
  botId: Id,
  telegramBotId: TelegramNumericId
}))
