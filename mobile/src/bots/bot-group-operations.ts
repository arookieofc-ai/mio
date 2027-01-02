import * as z from 'zod'
import { BotGroupSchema, BotGroupMessageSchema } from '../../../src/shared/bots/bot-group-schema'
import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

export const groupList = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.list',
  method: 'bots.groups.list',
  read: rpcResultVariant('groups', z.object({ groups: z.array(BotGroupSchema) }))
})
export const groupRead = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.read',
  method: 'bots.groups.read',
  read: rpcResultVariant(
    'group',
    z.object({
      group: BotGroupSchema,
      messages: z.array(BotGroupMessageSchema),
      hasEarlier: z.boolean()
    })
  )
})
export const groupCreate = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.create',
  method: 'bots.groups.create',
  read: rpcResultVariant('group-created', z.object({ group: BotGroupSchema }))
})
export const groupUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.update',
  method: 'bots.groups.update',
  read: rpcResultVariant('group-updated', z.object({ group: BotGroupSchema }))
})
export const groupSend = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.send',
  method: 'bots.groups.send',
  read: rpcResultVariant('group-sent', z.object({ message: BotGroupMessageSchema }))
})
export const groupStop = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.stop',
  method: 'bots.groups.stop',
  read: rpcResultVariant(
    'group-stopped',
    z.object({
      results: z.array(
        z.object({ ok: z.boolean(), refusal: z.object({ message: z.string() }).optional() })
      )
    })
  )
})
export const groupNewThread = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.new-thread',
  method: 'bots.groups.newThread',
  read: rpcResultVariant(
    'group-thread',
    z.object({ group: BotGroupSchema, threadId: z.string().min(1) })
  )
})
/** A group's place among the Bots section's rows, as a drag on the desktop saves it. */
export const groupReorder = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.reorder',
  method: 'bots.groups.reorder',
  read: rpcResultVariant('group-reordered', z.object({ ok: z.literal(true) }))
})
export const groupDelete = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.delete',
  method: 'bots.groups.delete',
  read: rpcResultVariant('group-deleted', z.object({}))
})

/** What each bot is for, from its SOUL.md. */
export const botRoster = deferredRpc.requireResultOrThrowMessage({
  name: 'bot-groups.roster',
  method: 'bots.roster',
  read: rpcResultVariant(
    'roster',
    z.object({
      bots: z.array(z.object({ id: z.string(), specialty: z.string().nullable() }))
    })
  )
})
