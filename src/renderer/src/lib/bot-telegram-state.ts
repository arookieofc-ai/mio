// Each host account's Telegram bots as its host reports them, read on demand and shared by
// every Telegram surface for that host (createConnectorHostState).
import {
  BOT_TELEGRAM_OFF,
  type ConnectorTelegramState
} from '../../../shared/connector-bot-telegram-contract'
import { BOT_SLACK_DESKTOP_ERRORS } from '../../../shared/connector-bot-slack-contract'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import { botTelegramCalls } from './bot-connector-host-calls'
import { createConnectorHostState } from './connector-host-state'

/** `off`: the host has no Telegram yet, so every Telegram surface reads failed. */
export type BotTelegramView =
  | { status: 'loading' }
  | { status: 'off' }
  | { status: 'ready'; telegram: ConnectorTelegramState }
  | { status: 'failed'; error: string }

async function askTelegram(hostId: ExecutionHostId): Promise<BotTelegramView> {
  try {
    const result = await botTelegramCalls(hostId).state()
    return result.ok
      ? { status: 'ready', telegram: result.value }
      : result.error === BOT_TELEGRAM_OFF
        ? { status: 'off' }
        : { status: 'failed', error: result.error }
  } catch {
    return { status: 'failed', error: BOT_SLACK_DESKTOP_ERRORS.failed }
  }
}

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
  ask: askTelegram,
  shape: botShape,
  returnUrl: () => null
})

export const refreshBotTelegram = telegram.refresh
/** Follows the host's Telegram until its bots change, e.g. while an owner sends the claim code. */
export const awaitTelegramChange = telegram.awaitChange
export const useBotTelegramRead = telegram.useRead
export const useBotTelegram = telegram.useView
export const useTelegramAwait = telegram.useAwait
