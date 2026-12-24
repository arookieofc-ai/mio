// `bots.chats.close`: `mio bot chats close`, for one or many of a bot's chats.
import { parseMioSessionAddress } from '../../../../shared/agent-session/identity/mio-session-address'
import { BOT_CHAT_ID_PREFIX, type BotChatCloseOutcome } from '../../../../shared/bots/bot-chat-row'
import { BotChatsClose } from '../../../../shared/rpc-contract/bots-params'
import { closeBotChatOnRequest } from '../../../bots/bot-chat-close-request'
import { LOOK_AROUND_REFUSAL } from '../../../bots/bot-look-around-policy'
import { ensurePersistedStructuredAgentSessionHostUnlessRefused } from '../../agent-session/installation/structured-agent-session-host-refusal'
import { defineMethod, InvalidArgumentError } from '../core'
import { namedMiollerBot } from './bots-caller-bot'

export const BOT_CHATS_CLOSE_METHOD = defineMethod({
  name: 'bots.chats.close',
  permission: 'host-admin',
  params: BotChatsClose,
  handler: async (params, context) => {
    const { runtime } = context
    // A paired computer cannot say whether its own caller is the owner or a teammate.
    if (context.pairedDeviceId !== undefined) {
      throw new InvalidArgumentError('Run this on the computer the bot lives on.')
    }
    const asking = params.callerSessionId
    if (asking && runtime.lookAround?.botOfLook(asking)) {
      throw new InvalidArgumentError(LOOK_AROUND_REFUSAL)
    }
    // The asking chat's bot and person are read from the chat host's records.
    await ensurePersistedStructuredAgentSessionHostUnlessRefused(() =>
      runtime.ensureStructuredAgentSessionHost()
    )
    const { bot } = namedMiollerBot(params, context)
    const chats: BotChatCloseOutcome[] = []
    for (const raw of params.chatIds) {
      const id = raw.trim()
      const bare = id.startsWith(BOT_CHAT_ID_PREFIX) ? id.slice(BOT_CHAT_ID_PREFIX.length) : id
      const chatId = parseMioSessionAddress(bare) ?? bare
      chats.push(await closeBotChatOnRequest(runtime, bot, chatId, asking))
    }
    return { bot: bot.name, chats }
  }
})
