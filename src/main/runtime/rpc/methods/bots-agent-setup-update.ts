import type { Bot } from '../../../../shared/bot-types'
import type { BotHostUpdates, BotUpdateParams } from '../../../../shared/rpc-contract/bots-params'
import { sameBotAgentSetup } from '../../../../shared/bots/bot-agent-setup'
import { prepareBotAgentSetupUpdate } from '../../../bots/bot-agent-setup-validation'
import { syncBotLaunchOptions } from '../../../bots/bot-launch-sync'
import { botUpdateChangeOriginOf } from '../callers/rpc-change-origin'
import type { RpcContext } from '../core'

export async function updateBotAgentSetup(
  params: BotUpdateParams,
  context: RpcContext
): Promise<{ bot: Bot; previousSetup: Pick<Bot, 'agent' | 'launch'> | null }> {
  const updates = params.updates
  const hasSetupMutation =
    updates.setupEdit !== undefined || updates.agent !== undefined || updates.launch !== undefined
  const preparedSetup = hasSetupMutation
    ? await prepareBotAgentSetupUpdate(context.runtime, params.botId, updates, context.caller)
    : null
  const { setupEdit: _setupEdit, ...persistedUpdates } = updates
  const hasNonSetupFields = Object.keys(persistedUpdates).some(
    (key) => key !== 'agent' && key !== 'launch'
  )
  const previous: { setup: Pick<Bot, 'agent' | 'launch'> | null } = { setup: null }
  const bot = await context.runtime.bots.update(params.botId, (current) => {
    previous.setup = {
      agent: current.agent,
      ...(current.launch ? { launch: current.launch } : {})
    }
    const setupFields = preparedSetup ? preparedSetup.resolve(current) : undefined
    if (preparedSetup && setupFields === null && !hasNonSetupFields) {
      return null
    }
    const nextUpdates: BotHostUpdates = { ...persistedUpdates, ...setupFields }
    return nextUpdates
  })
  const previousSetup = previous.setup
  // ast-grep-ignore: no-codex-shared-launch-homes -- This syncs bot Home Chat launch settings, not the removed shared Codex launch-home runtime.
  const launchChanged =
    previousSetup !== null &&
    (previousSetup.agent !== bot.agent ||
      !sameBotAgentSetup(previousSetup, {
        agent: bot.agent,
        ...(bot.launch ? { launch: bot.launch } : {})
      }))
  // ast-grep-ignore: no-codex-shared-launch-homes -- This syncs bot Home Chat launch settings, not the removed shared Codex launch-home runtime.
  if (launchChanged && previousSetup) {
    await syncBotLaunchOptions(
      context.runtime,
      bot.id,
      bot,
      previousSetup,
      botUpdateChangeOriginOf(context, params)
    )
  }
  return { bot, previousSetup }
}
