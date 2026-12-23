// Pure Telegram conversation id/account helpers shared before the local Telegram provider starts.
export const telegramReplyAccount = (id: string): string => `telegram:${id}`

export type TelegramConversationTarget = {
  telegramBotId: string
  chatId: number
  kind: 'dm' | 'topic' | 'chain'
  threadId?: number
  rootMessageId?: number
}

export function parseTelegramConversationExternalId(id: string): TelegramConversationTarget | null {
  const [prefix, telegramBotId, chatRaw, kind, refRaw] = id.split(':')
  const chatId = Number(chatRaw)
  if (prefix !== 'telegram' || !telegramBotId || !Number.isFinite(chatId)) {
    return null
  }
  if (kind === 'dm') {
    return { telegramBotId, chatId, kind: 'dm' }
  }
  const ref = Number(refRaw)
  return !Number.isFinite(ref)
    ? null
    : kind === 'topic'
      ? { telegramBotId, chatId, kind: 'topic', threadId: ref }
      : kind === 'chain'
        ? { telegramBotId, chatId, kind: 'chain', rootMessageId: ref }
        : null
}
