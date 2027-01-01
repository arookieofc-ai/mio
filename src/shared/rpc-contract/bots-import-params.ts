// Bringing a bot over from another app: what Mio finds on the bot's host, and the bot's plan and summary cards.
import { lazyZodObject } from '../schema/lazy-zod-schema'
import { BotImportDoneInputSchema, BotImportPlanInputSchema } from '../bots/bot-import-cards'
import { requiredString } from './rpc-param-primitives'

/** The bots other apps keep on this host. */
export const BotImportSources = lazyZodObject(() => ({}))

export const BotImportPlanCard = lazyZodObject(() => ({
  callerSessionId: requiredString("Run this from a bot's chat."),
  plan: BotImportPlanInputSchema
}))

export const BotImportDoneCard = lazyZodObject(() => ({
  callerSessionId: requiredString("Run this from a bot's chat."),
  done: BotImportDoneInputSchema
}))
