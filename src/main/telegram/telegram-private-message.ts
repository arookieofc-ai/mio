import type { Bot } from '../../shared/bot-types'
import type { LocalConnectorAdmission } from '../local-connectors/admission'
import {
  telegramConversationExternalId,
  telegramGreetingNotice,
  telegramTurnAwayNotice,
  type TelegramBotRef,
  type TelegramConversationTarget,
  type TelegramRouteDecision,
  type TelegramRoutedMessage
} from './telegram-addressing'
import type { TelegramMessage } from './telegram-api-types'

type TelegramAuthor = { id: string; name: string; fromBot: boolean }

const ANDROID_TOPIC_WINDOW_MS = 10_000

export async function routeTelegramPrivateMessage(
  botRef: TelegramBotRef,
  bot: Bot,
  msg: TelegramMessage,
  author: TelegramAuthor,
  rawText: string,
  now: number,
  admission: LocalConnectorAdmission,
  privateTopics: Map<string, { threadId: number; at: number }>,
  answeredByTyping?: (routed: TelegramRoutedMessage) => Promise<boolean>
): Promise<TelegramRouteDecision> {
  const botId = botRef.telegramBotId
  const topicKey = `${botId}:${msg.chat.id}`
  if (msg.forum_topic_created && msg.message_thread_id) {
    privateTopics.set(topicKey, { threadId: msg.message_thread_id, at: now })
    return { kind: 'ignore' }
  }
  let threadId =
    msg.is_topic_message && msg.message_thread_id !== 1 ? msg.message_thread_id : undefined
  const recent = msg.message_thread_id === undefined ? privateTopics.get(topicKey) : undefined
  if (recent && now - recent.at <= ANDROID_TOPIC_WINDOW_MS) {
    threadId = recent.threadId
    privateTopics.delete(topicKey)
  }
  const decision = admission.evaluate(
    bot,
    botRef.ownerUserId,
    {
      accountId: botId,
      place: { kind: 'dm', chatId: String(msg.chat.id) },
      author,
      text: rawText
    },
    now
  )
  if (decision.kind === 'notice') {
    return telegramTurnAwayNotice(botRef, msg, decision.text, decision.releaseNotice, threadId)
  }
  if (decision.kind !== 'admit') {
    return { kind: 'ignore' }
  }
  if (rawText === '/start') {
    return telegramGreetingNotice(botRef, msg.chat.id, author.name, bot.name, threadId)
  }
  const target: TelegramConversationTarget = threadId
    ? { telegramBotId: botId, chatId: msg.chat.id, kind: 'topic', threadId }
    : { telegramBotId: botId, chatId: msg.chat.id, kind: 'dm' }
  const routed: TelegramRoutedMessage = {
    kind: 'message',
    bot,
    botRef,
    message: msg,
    externalId: telegramConversationExternalId(target),
    target,
    text: rawText,
    senderId: author.id,
    senderName: author.name,
    role: decision.role,
    isDm: true,
    isNewThread: false,
    context: []
  }
  return (await answeredByTyping?.(routed)) ? { kind: 'ignore' } : routed
}
