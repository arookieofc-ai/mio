import {
  BotGroupCreate,
  BotGroupRead,
  BotGroupSend,
  BotGroupUpdate,
  BotGroupStop,
  BotGroupDelete,
  BotGroupNewThread,
  BotGroupRenameThread,
  BotGroupReorder
} from '../../../../shared/bots/bot-group'
import { runtimeBotGroups } from '../../../bots/bot-group-runtime'
import { workspaceMethod } from './method-by-permission'
import type { RpcContext } from '../core'

/** Rooms are run by their human owner, on the desktop or a paired device. */
export function assertBotGroupOwner(context: Pick<RpcContext, 'caller'>): void {
  if (context.caller?.kind === 'desktop' || context.caller?.kind === 'paired-device') {
    return
  }
  throw new Error(
    'Use the group chat as its human owner. Bots use the explicit question or handoff action.'
  )
}

/** Bots on other computers join or leave only from this computer's own window. */
function assertRemoteRosterCaller(
  context: Pick<RpcContext, 'caller' | 'runtime'>,
  remoteBots: readonly unknown[] | undefined
): void {
  if (remoteBots !== undefined && context.caller?.kind !== 'desktop') {
    throw new Error(
      `To add or remove bots from other computers, use ${context.runtime.readMachineName()}.`
    )
  }
}

export const BOT_GROUP_METHODS = [
  workspaceMethod('bots.groups.list', null, (_params, { runtime }) => ({
    groups: runtime.bots.enabled() ? runtimeBotGroups(runtime).store.listing() : []
  })),
  workspaceMethod('bots.groups.create', BotGroupCreate, async (params, context) => {
    assertBotGroupOwner(context)
    assertRemoteRosterCaller(context, params.remoteBots)
    return { group: await runtimeBotGroups(context.runtime).create(params) }
  }),
  workspaceMethod('bots.groups.update', BotGroupUpdate, async (params, context) => {
    assertBotGroupOwner(context)
    assertRemoteRosterCaller(context, params.remoteBots)
    return { group: await runtimeBotGroups(context.runtime).update(params) }
  }),
  workspaceMethod('bots.groups.reorder', BotGroupReorder, (params, context) => {
    assertBotGroupOwner(context)
    const groups = runtimeBotGroups(context.runtime)
    groups.store.get(params.groupId)
    groups.store.setSidebarOrder(params.groupId, params.sidebarOrder)
    groups.changed()
    return { ok: true }
  }),
  workspaceMethod('bots.groups.read', BotGroupRead, async (params, context) => {
    assertBotGroupOwner(context)
    return runtimeBotGroups(context.runtime).read(
      params.groupId,
      params.beforeSequence,
      params.threadId
    )
  }),
  workspaceMethod('bots.groups.send', BotGroupSend, async (params, context) => {
    assertBotGroupOwner(context)
    return {
      message: await runtimeBotGroups(context.runtime).send(params, {
        local: context.caller?.kind === 'desktop'
      })
    }
  }),
  workspaceMethod('bots.groups.stop', BotGroupStop, async (params, context) => {
    assertBotGroupOwner(context)
    return {
      results: await runtimeBotGroups(context.runtime).stop(
        params.groupId,
        params.botId,
        params.threadId
      )
    }
  }),
  workspaceMethod('bots.groups.newThread', BotGroupNewThread, async (params, context) => {
    assertBotGroupOwner(context)
    return runtimeBotGroups(context.runtime).newThread(params.groupId)
  }),
  workspaceMethod('bots.groups.renameThread', BotGroupRenameThread, async (params, context) => {
    assertBotGroupOwner(context)
    return { group: await runtimeBotGroups(context.runtime).renameThread(params) }
  }),
  workspaceMethod('bots.groups.delete', BotGroupDelete, async (params, context) => {
    assertBotGroupOwner(context)
    await runtimeBotGroups(context.runtime).delete(params.groupId)
    return { deleted: true }
  })
]
