import type { Bot } from '../../shared/bot-types'
import {
  displayNameOf,
  telegramGreetingNotice,
  type TelegramBotRef,
  type TelegramRouteDecision
} from './telegram-addressing'
import type { TelegramMessage, TelegramUser } from './telegram-api-types'

export async function routeUnclaimedTelegramMessage(
  botRef: TelegramBotRef,
  bot: Bot,
  msg: TelegramMessage | undefined,
  claimOwner?: (telegramBotId: string, from: TelegramUser, text: string) => Promise<boolean>
): Promise<TelegramRouteDecision> {
  const from = msg?.from
  if (!msg || msg.chat.type !== 'private' || !from || from.is_bot || !msg.text) {
    return { kind: 'ignore' }
  }
  if (!(await claimOwner?.(botRef.telegramBotId, from, msg.text))) {
    return { kind: 'ignore' }
  }
  const threadId =
    msg.is_topic_message && msg.message_thread_id !== 1 ? msg.message_thread_id : undefined
  return telegramGreetingNotice(botRef, msg.chat.id, displayNameOf(from), bot.name, threadId)
}
