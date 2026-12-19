// Home names the bot's one Chat; a Home Chat a new one replaced becomes an ordinary chat of the bot's.
import type { Bot } from '../../shared/bot-types'
import { isMioSessionId } from '../../shared/agent-session/identity/mio-session-address'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { createCanonicalMioSessionResolver } from '../runtime/orchestration/addressing/session-lineage/canonical-mio-session-id'

/** The Chat's tab name. */
export const BOT_CHAT_NAME = 'Home'

/** A chat Mio named Home: the bot's Chat, or one replaced before replaced Homes were renamed. */
export function bearsBotHomeName(conversation: {
  conversationName?: string
  conversationNameSource?: 'user'
}): boolean {
  return (
    conversation.conversationName === BOT_CHAT_NAME &&
    conversation.conversationNameSource === 'user'
  )
}

export type BotHomeHost = Pick<
  StructuredAgentSessionHost,
  'setUserConversationName' | 'isSessionTabVisible' | 'setSessionTabVisibility'
> & {
  deps: {
    store: Pick<
      StructuredAgentSessionHost['deps']['store'],
      'listConversations' | 'lineageRevision'
    >
  }
}

/** A new Home Chat takes the name. The Home it replaced keeps no tab, even when its stop won but
 *  its tab bookkeeping lost a race, so no restore reopens it; and it gives up the name. */
export async function nameNewHome(
  host: BotHomeHost,
  bot: Bot & { chatSessionId: string },
  replaced: string | null | undefined
): Promise<void> {
  await host.setUserConversationName(bot.chatSessionId, BOT_CHAT_NAME, 'rename')
  if (replaced && host.isSessionTabVisible(replaced)) {
    await host.setSessionTabVisibility(replaced, false)
  }
  await releaseReplacedHomes(host, bot)
}

export function botHomeRootOf(host: Pick<BotHomeHost, 'deps'>) {
  const resolve = createCanonicalMioSessionResolver({
    listRecords: host.deps.store.listConversations,
    lineageRevision: host.deps.store.lineageRevision
  })
  // By /clear root, so a Chat continued by /clear stays the Chat.
  const rootOf = (id: string): string => (isMioSessionId(id) ? resolve(id) : id)
  return rootOf
}

/** Every Home in the bot's home but its Chat gives up the name and is named from its content, as
 *  side chats are. Naming is metadata: a chat that cannot be renamed keeps its name, blocking nothing. */
export async function releaseReplacedHomes(host: BotHomeHost, bot: Bot): Promise<void> {
  const home = folderWorkspaceKey(bot.folderWorkspaceId)
  const rootOf = botHomeRootOf(host)
  const chat = bot.chatSessionId ? rootOf(bot.chatSessionId) : null
  for (const conversation of host.deps.store.listConversations()) {
    if (
      conversation.location.workspaceId === home &&
      bearsBotHomeName(conversation) &&
      rootOf(conversation.sessionId) !== chat
    ) {
      await host
        .setUserConversationName(conversation.sessionId, BOT_CHAT_NAME, 'release')
        .catch((error: unknown) =>
          console.warn('[bots] renaming a replaced Home Chat failed:', error)
        )
    }
  }
}
