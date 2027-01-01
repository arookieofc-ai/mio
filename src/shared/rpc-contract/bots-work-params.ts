import { lazyZodObject } from '../schema/lazy-zod-schema'
import { OptionalString, requiredString } from './rpc-param-primitives'

/** `mio bot work list`: the work a bot started; from its chat when no bot is named. */
export const BotWorkList = lazyZodObject(() => ({
  botId: OptionalString,
  callerSessionId: OptionalString
}))

/** `mio bot work forget`: the owner said to drop this conversation's work and start fresh. */
export const BotWorkForget = lazyZodObject(() => ({
  callerSessionId: requiredString('Run this from the conversation whose work to forget.')
}))
