import type { Bot } from '../../shared/bot-types'
import { requireBotStore, requireStoredBot } from './bot-controller-store'
import type { BotControllerDependencies } from './bot-controller'

export function updateBotChatSession(
  deps: Pick<BotControllerDependencies, 'getStore' | 'notifyBotsWritten'>,
  botId: string,
  chatSessionId: string
): Bot {
  const store = requireBotStore(deps.getStore())
  const bot = requireStoredBot(store, botId)
  const next: Bot = { ...bot, chatSessionId, updatedAt: Date.now() }
  store.saveBot(next)
  deps.notifyBotsWritten(false)
  return next
}
