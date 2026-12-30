import {
  getRealReply,
  telegramConversationExternalId,
  type TelegramBotRef,
  type TelegramConversationTarget
} from './telegram-addressing'
import type { TelegramStateStore, TelegramTrackedThread } from './telegram-state-store'
import type { TelegramMessage } from './telegram-api-types'

export function findTelegramGroupThread(
  stateStore: TelegramStateStore,
  botId: string,
  msg: TelegramMessage
) {
  const topicId =
    msg.chat.is_forum && msg.is_topic_message === true && msg.message_thread_id !== 1
      ? msg.message_thread_id || undefined
      : undefined
  const isTopic = topicId !== undefined
  const reply = getRealReply(msg)
  const bound =
    isTopic && topicId !== undefined
      ? stateStore.findThreadByTopic(botId, msg.chat.id, topicId)
      : reply
        ? stateStore.findThreadByReply(botId, msg.chat.id, reply.message_id)
        : null
  return { topicId, bound }
}

export async function bindTelegramGroupMessage(
  stateStore: TelegramStateStore,
  botRef: TelegramBotRef,
  msg: TelegramMessage,
  topicId: number | undefined,
  bound: TelegramTrackedThread | null,
  now: number
) {
  const botId = botRef.telegramBotId
  const rootMessageId = bound?.rootMessageId ?? msg.message_id
  const target: TelegramConversationTarget =
    topicId !== undefined
      ? { telegramBotId: botId, chatId: msg.chat.id, kind: 'topic', threadId: topicId }
      : { telegramBotId: botId, chatId: msg.chat.id, kind: 'chain', rootMessageId }
  const externalId = telegramConversationExternalId(target)

  await stateStore.bindThread(botId, {
    conversationId: externalId,
    botId: botRef.botId,
    chatId: msg.chat.id,
    kind: target.kind,
    threadId: target.threadId,
    rootMessageId: target.rootMessageId,
    lastHandledMessageId: Math.max(bound?.lastHandledMessageId ?? 0, msg.message_id),
    messageIds: target.kind === 'chain' ? [rootMessageId, msg.message_id] : [msg.message_id],
    updatedAt: now
  })

  return { externalId, target }
}
