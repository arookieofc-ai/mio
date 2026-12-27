import type { Bot } from '../../shared/bot-types'
import type { ConnectorReplyJournal } from '../connector-cloud/connector-reply-outbox'
import type { ExternalConversationHost } from '../external-conversations/external-conversation-host'
import type { ExternalConversationSeam } from '../external-conversations/external-conversation-seam'
import type { TelegramCredentialStore } from './telegram-credential-store'
import type { UpdateBotFn } from './telegram-setup-service'
import type { TelegramStateStore } from './telegram-state-store'

export type TelegramHostServiceDeps = {
  userDataPath: string
  getBots: () => readonly Bot[]
  seam: () => ExternalConversationSeam | null
  host: () => ExternalConversationHost
  replyJournal?: () => ConnectorReplyJournal | null
  credentialStore?: TelegramCredentialStore
  stateStore?: TelegramStateStore
  isEnabled?: () => boolean
  apiBaseUrl?: string
  fetchFn?: typeof fetch
  now?: () => number
  /** Writes the bot record; a claimed owner is saved on its Telegram link. */
  updateBot?: UpdateBotFn
  onStateChanged?: () => void
}
