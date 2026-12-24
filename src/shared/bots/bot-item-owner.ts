// Owning-bot attribution for Mio-authored item mail, used to keep folded item mail grouped by bot.
import { normalizeAgentSessionConversationName } from '../agent-session/conversation-naming/agent-session-conversation-name'
import type { AgentMessageSource } from '../agent-session/journal/agent-session-message-source'
import { BOT_ITEM_MAIL_SENDER } from './bot-item-mail-sender'

export const BOT_ITEM_OWNER_ID_MAX_LENGTH = 200

export type BotItemOwner = Readonly<{
  botId: string
  name: string
}>

/** Normalized owning-bot descriptor, or null when either id or display name is empty. */
export function normalizeBotItemOwner(
  botId: string | null | undefined,
  name: unknown
): BotItemOwner | null {
  const id = typeof botId === 'string' ? botId.trim() : ''
  if (!id || id.length > BOT_ITEM_OWNER_ID_MAX_LENGTH) {
    return null
  }
  const normalizedName = normalizeAgentSessionConversationName(name)
  return normalizedName ? { botId: id, name: normalizedName } : null
}

/** Validate an unknown value as a normalized owning-bot descriptor, or null when absent/invalid. */
export function readBotItemOwner(value: unknown): BotItemOwner | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  return 'botId' in value && typeof value.botId === 'string' && 'name' in value
    ? normalizeBotItemOwner(value.botId, value.name)
    : null
}

/** True when a message source carries only Mio's reserved item-mail sender. */
function isBotItemMailSource(from: AgentMessageSource | undefined): boolean {
  const mail = from?.orchestration
  return (
    mail?.message === 'mail-notice' &&
    Array.isArray(mail.messages) &&
    mail.messages.length > 0 &&
    mail.messages.every((entry) => entry && entry.from === BOT_ITEM_MAIL_SENDER)
  )
}

/** True when every entry on a Mio item-mail notice carries the host's owner-only stamp. */
export function isOwnerSourcedBotItemMail(from: AgentMessageSource | undefined): boolean {
  return (
    isBotItemMailSource(from) &&
    from?.orchestration?.message === 'mail-notice' &&
    from.orchestration.messages.every((entry) => entry.ownerSourced === true)
  )
}

/** An item-mail JSON payload object, parsed only when it names `field`. */
function botItemMailPayload(payload: string | null | undefined, field: string): object | null {
  if (!payload || !payload.includes(`"${field}"`)) {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return null
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
}

/** Read the optional owning-bot descriptor persisted in a Mio-authored item-mail JSON payload. */
export function parseBotItemMailOwner(payload: string | null | undefined): BotItemOwner | null {
  const parsed = botItemMailPayload(payload, 'itemOwner')
  return parsed && 'itemOwner' in parsed ? readBotItemOwner(parsed.itemOwner) : null
}

/** Whether an item-mail JSON payload carries Mio's owner-only stamp. */
export function parseBotItemMailOwnerSourced(payload: string | null | undefined): boolean {
  const parsed = botItemMailPayload(payload, 'ownerSourced')
  return parsed !== null && 'ownerSourced' in parsed && parsed.ownerSourced === true
}

/** The uids of the items an item-mail JSON payload changed. */
export function parseBotItemMailUids(payload: string | null | undefined): string[] {
  const parsed = botItemMailPayload(payload, 'botItems')
  const items: unknown = parsed && 'botItems' in parsed ? parsed.botItems : null
  return Array.isArray(items)
    ? items.flatMap((item: unknown) =>
        item && typeof item === 'object' && 'uid' in item && typeof item.uid === 'string'
          ? [item.uid]
          : []
      )
    : []
}
