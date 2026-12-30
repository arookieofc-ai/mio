import type { Automation } from '../../../../shared/automations/automation-definition'
import type { Bot } from '../../../../shared/bot-types'
import type { AutomationDestination } from '../../../../shared/automations/ownership/automation-owner-precondition'
import type { AutomationWebhookSaves } from '../../../webhooks/automation-webhook-saves'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { ConnectorRefResolver } from '../../../connector-cloud/connector-ref-resolution'
import type { TriggerPeopleSearch } from '../../../automations/bot-trigger-people'
import {
  assertAutomationBotAtWrite,
  botAutomationAgent,
  botAutomationTarget,
  requireCreatableAutomationBot,
  assertThreadReplies,
  resolveRuntimeAutomationTarget,
  type BotChatLookup
} from './runtime-automation-target'
import { botAutomationCreateRules } from './runtime-automation-bot-update'
import {
  assertAutomationRunContextMatchesTarget,
  type RuntimeAutomationCreateInput,
  type RuntimeAutomationTargetResolvers
} from './runtime-automation-run-context'

export type RuntimeAutomationCreateContext = {
  store: RuntimeStore | null
  resolvers: RuntimeAutomationTargetResolvers
  webhooks: AutomationWebhookSaves
  takesThreadReplies: () => boolean
  triggerPeople: (bot: Bot) => TriggerPeopleSearch | null
  placeRefs: () => ConnectorRefResolver | null
  cloudTriggers: () => { own: boolean; github2: boolean; workflows: boolean; ciFinished: boolean }
  botChat: BotChatLookup
}

export async function createRuntimeAutomation(
  context: RuntimeAutomationCreateContext,
  input: RuntimeAutomationCreateInput,
  destination?: AutomationDestination,
  beforeWrite?: () => void
): Promise<Automation> {
  const { store } = context
  if (!store?.createAutomation) {
    throw new Error('runtime_unavailable')
  }
  const createAutomation = store.createAutomation.bind(store)
  const bot = requireCreatableAutomationBot(store, input, context.webhooks)
  assertThreadReplies(context.takesThreadReplies, input.bot)
  const target = bot
    ? botAutomationTarget(bot)
    : await resolveRuntimeAutomationTarget(context.resolvers, input)
  beforeWrite?.()
  assertAutomationRunContextMatchesTarget(input.runContext, target.repo)
  if (input.reuseSession && target.workspaceMode !== 'existing') {
    throw new Error('Session reuse requires an existing workspace target.')
  }
  const { on: rules, bot: botTarget } = await botAutomationCreateRules(context, bot, input)
  const chosen = destination ?? input.destination
  return await context.webhooks.save(bot && { botId: bot.id }, rules, async (on, id) => {
    assertAutomationBotAtWrite(store, botTarget)
    const automation = createAutomation(
      {
        creationKey: input.creationKey,
        name: input.name,
        prompt: input.prompt,
        precheck: input.precheck,
        agentId: bot ? botAutomationAgent(botTarget, bot) : input.agentId,
        extraAgentArgs: input.extraAgentArgs,
        launchSetupPatch: input.launchSetupPatch,
        runContext: input.runContext,
        sourceContext: input.sourceContext,
        ...(botTarget ? { bot: botTarget } : {}),
        ...(input.pipeline ? { pipeline: input.pipeline } : {}),
        ...(on ? { on } : {}),
        ...(input.once ? { once: input.once } : {}),
        projectId: target.projectId,
        workspaceMode: target.workspaceMode,
        workspaceId: target.workspaceId,
        baseBranch: input.baseBranch,
        setupDecision: input.setupDecision,
        setupTrustHash: input.setupTrustHash,
        reuseSession: input.reuseSession,
        timezone: input.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        timezoneExplicit: input.timezoneExplicit,
        rrule: input.rrule,
        dtstart: input.dtstart,
        enabled: input.enabled,
        missedRunGraceMinutes: input.missedRunGraceMinutes,
        createdBy: input.createdBy
      },
      { destination: chosen, id, resolvedRepo: target.repo ?? undefined }
    )
    await store.flushPendingOrThrowAsync?.({ drainToStableGeneration: false })
    return automation
  })
}
