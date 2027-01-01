import {
  BotChatSearch,
  BotChatsOwn,
  BotChatTreeRead
} from '../../../../shared/rpc-contract/bots-params'
import { readSharedBotChatTree, runtimeBotChatTreeHost } from '../../../bots/bot-chat-tree-host'
import { readBotOwnChatPanes } from '../../../bots/bot-own-chat-panes'
import { runtimeBotChatSearchHost, searchBotChats } from '../../../bots/bot-chat-search-host'
import { workspaceMethod } from './method-by-permission'

export const BOT_CHAT_TREE_METHODS = [
  workspaceMethod('bots.chatTree', BotChatTreeRead, async (params, { runtime }) =>
    readSharedBotChatTree(runtime, params)
  ),
  // Each bot's own side chats, pane and title, so its row's line says what any of them is doing.
  workspaceMethod('bots.chats.own', BotChatsOwn, async (params, { runtime }) => ({
    chats: await readBotOwnChatPanes(runtimeBotChatTreeHost(runtime), params.botIds)
  })),
  workspaceMethod('bots.chats.search', BotChatSearch, (params, { runtime }) =>
    searchBotChats(runtimeBotChatSearchHost(runtime), params)
  )
]
