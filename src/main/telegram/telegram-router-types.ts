import type { Bot } from '../../shared/bot-types'
import type { TelegramUser } from './telegram-api-types'
import type { TelegramRoutedMessage } from './telegram-addressing'
import type { TelegramRecentContext } from './telegram-recent-context'
import type { TelegramStateStore } from './telegram-state-store'

export type TelegramRouterDeps = {
  stateStore: TelegramStateStore
  recentContext: TelegramRecentContext
  getBot: (botId: string) => Bot | null
  /** A bot connected by token has no owner yet: true when this DM's text is its pair code. */
  claimOwner?: (telegramBotId: string, from: TelegramUser, text: string) => Promise<boolean>
  onChatMigrated?: (oldId: string, newId: string) => void
  answeredByTyping?: (routed: TelegramRoutedMessage) => Promise<boolean>
  now?: () => number
}
