// Owning-bot attribution for Mio-authored item mail, used to keep folded item mail grouped by bot.
import { normalizeAgentSessionConversationName } from '../agent-session/conversation-naming/agent-session-conversation-name'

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

/** Read the optional owning-bot descriptor persisted in an item-mail JSON payload. */
export function parseBotItemMailOwner(payload: string | null | undefined): BotItemOwner | null {
  if (!payload || !payload.includes('"itemOwner"')) {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !('itemOwner' in parsed)) {
    return null
  }
  return readBotItemOwner(parsed.itemOwner)
}
