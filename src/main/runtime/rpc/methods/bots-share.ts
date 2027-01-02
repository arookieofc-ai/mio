// Sharing a bot by link: build the candidate, publish it, move or stop the bot's one link.
import type { Bot } from '../../../../shared/bot-types'
import {
  BotSharePartView,
  BotSharePublish,
  BotSharePrepare,
  BotShareStatusParams,
  BotShareStop
} from '../../../../shared/rpc-contract/bots-share-params'
import type { MioRuntimeService } from '../../mio-runtime'
import { workspaceMethod } from './method-by-permission'
import { InvalidArgumentError, type RpcContext } from '../core'

export const BOT_SHARE_UNKNOWN_CALLER = 'Share a bot from Mio or its `mio` CLI.'

/** Anyone who can reach the bot through Mio (a window, a paired device, or an agent's `mio` CLI,
 *  here or over a pairing) can already read and paste its files, so all of them may share; only a
 *  client with no proven identity is refused. */
export function assertTrustedCaller(context: RpcContext): void {
  context.runtime.bots.assertEnabled()
  if (!context.caller) {
    throw new InvalidArgumentError(BOT_SHARE_UNKNOWN_CALLER)
  }
}

function authorizedBot(context: RpcContext, botId: string): Bot {
  assertTrustedCaller(context)
  return botOf(context.runtime, botId)
}

function botOf(runtime: MioRuntimeService, botId: string): Bot {
  const bot = runtime.bots.list().find((entry) => entry.id === botId)
  if (!bot) {
    throw new InvalidArgumentError('No such bot.')
  }
  return bot
}

export const BOT_SHARE_METHODS = [
  workspaceMethod(
    'bots.share.prepare',
    BotSharePrepare,
    async (
      { botId, setupNote, last, localOnly, skillsSession, reuseSkills, ...selection },
      context
    ) =>
      (await context.runtime.botShares()).prepare(authorizedBot(context, botId), selection, {
        setupNote,
        last,
        localOnly,
        session: skillsSession,
        reuseSkills
      })
  ),
  workspaceMethod(
    'bots.share.publish',
    BotSharePublish,
    async ({ botId, candidateId, setupNote = '', link }, context) => {
      const bot = authorizedBot(context, botId)
      const shares = await context.runtime.botShares()
      return link
        ? shares.update(bot, candidateId, setupNote, link)
        : shares.publish(bot, candidateId, setupNote)
    }
  ),
  workspaceMethod(
    'bots.share.view',
    BotSharePartView,
    async ({ botId, candidateId, part }, context) => ({
      files: await (
        await context.runtime.botShares()
      ).view(authorizedBot(context, botId), candidateId, part)
    })
  ),
  workspaceMethod('bots.share.stop', BotShareStop, async ({ shareId, botId }, context) => {
    assertTrustedCaller(context)
    return (await context.runtime.botShares()).stop(shareId, botId)
  }),
  // Every live bot link the owner has; botShareStatusOf reads one bot's from it.
  workspaceMethod('bots.share.status', BotShareStatusParams, async ({ botId }, context) => {
    assertTrustedCaller(context)
    return (await context.runtime.botShares()).list(context.runtime.bots.list(), botId)
  })
]
