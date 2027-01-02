// Host RPC methods for Telegram one-tap Managed Bots setup, pasted tokens, privacy check, people lookup & disconnect.
import { resolveMioVersion } from '../../../connector-cloud/connector-diagnostics'
import { BOT_TELEGRAM_OFF } from '../../../../shared/connector-bot-telegram-contract'
import {
  BotTelegramConnectToken,
  BotTelegramDisconnect,
  BotTelegramId,
  BotTelegramPairingId,
  BotTelegramPeople,
  BotTelegramStartPairing
} from '../../../../shared/rpc-contract/bots-connector-setup-params'
import { createLocalConnectorRpc } from '../../../connector-cloud/local-connector-host-rpc'
import {
  TelegramCredentialStore,
  type TelegramBotCredential
} from '../../../telegram/telegram-credential-store'
import { buildTelegramDiagnosticsBundle } from '../../../telegram/telegram-diagnostics'
import type { TelegramHostService } from '../../../telegram/telegram-host-service'
import { createTelegramPairingClient } from '../../../telegram/telegram-pairing-client'
import {
  cancelTelegramPairing,
  checkTelegramPrivacy,
  clearWebhookAndFinishPairing,
  disconnectTelegramBot,
  listTelegramCandidatePeople,
  pollTelegramPairing,
  startTelegramPairing
} from '../../../telegram/telegram-setup-service'
import { telegramConnectorOn } from '../../../telegram/telegram-switch'
import {
  connectTelegramWithToken,
  telegramClaimState
} from '../../../telegram/telegram-token-connect'
import type { RpcContext } from '../core'
import { accountsAdminMethod } from './method-by-permission'

type TelegramRpcResult<T> = { ok: true; value: T } | { ok: false; error: string }
const ok = <T>(value: T): TelegramRpcResult<T> => ({ ok: true, value })
const fail = <T>(error: string): TelegramRpcResult<T> => ({ ok: false, error })

const updateBot =
  (ctx: RpcContext) => (id: string, u: Parameters<typeof ctx.runtime.bots.update>[1]) =>
    ctx.runtime.bots.update(id, u)
const pairingClient = (ctx: RpcContext) =>
  createTelegramPairingClient({ cloud: () => ctx.runtime.getConnectorCloud() })

const telegramRpc = createLocalConnectorRpc<RpcContext, TelegramHostService, TelegramBotCredential>(
  {
    offError: BOT_TELEGRAM_OFF,
    isEnabled: telegramConnectorOn,
    getHost: (ctx) => ctx.runtime.telegramHost,
    getLifecycle: (ctx) => ctx.runtime.telegramHostLifecycle,
    overwriteCredentials: (filePath, cred) =>
      new TelegramCredentialStore(filePath).overwriteWithBot(cred)
  }
)

export const BOT_TELEGRAM_METHODS = [
  accountsAdminMethod('bots.telegram.state', null, (_p, ctx) =>
    telegramRpc.readState(ctx, (host) => ({ bots: host.listBotStatuses() }), { bots: [] })
  ),
  accountsAdminMethod(
    'bots.telegram.startPairing',
    BotTelegramStartPairing,
    ({ botId, replaceTelegramBotId, profilePhotoJpeg }, ctx) =>
      telegramRpc.withSetupHost(ctx, async () => {
        const bot = ctx.runtime.bots.list().find((e) => e.id === botId)
        const account = ctx.runtime.getConnectorCloud()?.knownAccount?.()
        return bot
          ? startTelegramPairing(pairingClient(ctx), bot, replaceTelegramBotId, undefined, {
              account,
              profilePhotoJpeg
            })
          : fail('bot_not_found')
      })
  ),
  accountsAdminMethod('bots.telegram.pollPairing', BotTelegramPairingId, ({ pairingId }, ctx) =>
    telegramRpc.withSetupHost(ctx, async (host, recovery) =>
      ok(
        await pollTelegramPairing({
          pairingClient: pairingClient(ctx),
          host: host ?? recovery!.overwriteAndStart,
          updateBot: updateBot(ctx),
          pairingId,
          apiBaseUrl: ctx.runtime.telegramHostLifecycle?.endpointOverride,
          getCurrentAccount: () => ctx.runtime.getConnectorCloud()?.knownAccount?.()
        })
      )
    )
  ),
  accountsAdminMethod('bots.telegram.cancelPairing', BotTelegramPairingId, ({ pairingId }, ctx) =>
    telegramRpc.withSetupHost(ctx, async () => {
      cancelTelegramPairing(pairingId)
      return ok(undefined)
    })
  ),
  accountsAdminMethod(
    'bots.telegram.clearWebhookAndConnect',
    BotTelegramPairingId,
    ({ pairingId }, ctx) =>
      telegramRpc.withSetupHost(ctx, async (host, recovery) =>
        ok(
          await clearWebhookAndFinishPairing({
            host: host ?? recovery!.overwriteAndStart,
            updateBot: updateBot(ctx),
            pairingId,
            apiBaseUrl: ctx.runtime.telegramHostLifecycle?.endpointOverride
          })
        )
      )
  ),
  accountsAdminMethod(
    'bots.telegram.connectToken',
    BotTelegramConnectToken,
    ({ botId, token, replaceTelegramBotId }, ctx) =>
      telegramRpc.withSetupHost(ctx, async (host, recovery) => {
        const bots = ctx.runtime.bots.list()
        const bot = bots.find((e) => e.id === botId)
        return bot
          ? connectTelegramWithToken({
              host: host ?? recovery!.overwriteAndStart,
              allBots: bots,
              updateBot: updateBot(ctx),
              bot,
              token,
              replaceTelegramBotId,
              apiBaseUrl: ctx.runtime.telegramHostLifecycle?.endpointOverride
            })
          : fail('bot_not_found')
      })
  ),
  accountsAdminMethod('bots.telegram.claimState', BotTelegramId, ({ telegramBotId }, ctx) =>
    telegramRpc.withHost(ctx, async (host) => telegramClaimState(host, telegramBotId))
  ),
  accountsAdminMethod('bots.telegram.checkPrivacy', BotTelegramId, ({ telegramBotId }, ctx) =>
    telegramRpc.withHost(ctx, async (host) => ok(await checkTelegramPrivacy(host, telegramBotId)))
  ),
  accountsAdminMethod('bots.telegram.retry', BotTelegramId, ({ telegramBotId }, ctx) =>
    telegramRpc.withHost(ctx, async (host) =>
      host.retryPoller(telegramBotId) ? ok(undefined) : fail('not_connected')
    )
  ),
  accountsAdminMethod('bots.telegram.people', BotTelegramPeople, ({ telegramBotId, query }, ctx) =>
    telegramRpc.withHost(ctx, async (host) =>
      ok(await listTelegramCandidatePeople(host, telegramBotId, query))
    )
  ),
  accountsAdminMethod(
    'bots.telegram.disconnect',
    BotTelegramDisconnect,
    ({ botId, telegramBotId }, ctx) =>
      telegramRpc.withHost(ctx, async (host) => {
        await disconnectTelegramBot(host, updateBot(ctx), botId, telegramBotId)
        return ok(undefined)
      })
  ),
  accountsAdminMethod('bots.telegram.exportDiagnostics', BotTelegramId, ({ telegramBotId }, ctx) =>
    telegramRpc.withHost(ctx, async (h) => {
      const bundle = buildTelegramDiagnosticsBundle({
        telegramBotId,
        credential: h.getCredential(telegramBotId),
        poller: h.getPollerDiagnostics(telegramBotId),
        mioVersion: resolveMioVersion()
      })
      return ok({ json: JSON.stringify(bundle, null, 2) })
    })
  )
] as const
