// Each host account's Telegram bots as its host reports them, read on demand and shared by
// every Telegram surface for that host (createConnectorHostState).
import {
  BOT_TELEGRAM_OFF,
  type ConnectorTelegramState
} from '../../../shared/connector-bot-telegram-contract'
import { botTelegramCalls } from './bot-connector-host-calls'
import {
  createConnectorHostState,
  type ConnectorView,
  readConnectorView
} from './connector-host-state'

/** `off`: the host has no Telegram yet, so every Telegram surface reads failed. */
export type BotTelegramView = ConnectorView<{ status: 'ready'; telegram: ConnectorTelegramState }>

/** Which bots are linked, as whom, and how their polling stands: what a setup changes. */
function botShape(current: BotTelegramView): string | null {
  return current.status === 'ready'
    ? JSON.stringify(
        current.telegram.bots.map((bot) => [
          bot.telegramBotId,
          bot.botId,
          bot.botUsername,
          bot.ownerTelegramUserId,
          bot.pollState
        ])
      )
    : null
}

const telegram = createConnectorHostState<BotTelegramView>({
  loading: { status: 'loading' },
  ask: (hostId) =>
    readConnectorView(
      () => botTelegramCalls(hostId).state(),
      BOT_TELEGRAM_OFF,
      (state) => ({ status: 'ready', telegram: state })
    ),
  shape: botShape,
  returnUrl: () => null
})

export const refreshBotTelegram = telegram.refresh
/** Follows the host's Telegram until its bots change, e.g. while an owner sends the claim code. */
export const awaitTelegramChange = telegram.awaitChange
export const useBotTelegramRead = telegram.useRead
export const useBotTelegram = telegram.useView
export const useTelegramAwait = telegram.useAwait
