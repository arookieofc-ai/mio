import {
  WebhookCallShow,
  WebhookCalls,
  WebhookCard,
  WebhookCheck,
  WebhookDelete,
  WebhookPause,
  WebhookReveal,
  WebhookRotate,
  WebhookSample,
  WebhookSecret,
  WebhooksList
} from '../../../../shared/rpc-contract/webhooks-params'
import type { WebhookHostService } from '../../../webhooks/webhook-host-service'
import { dropWebhookRule } from '../../../webhooks/webhook-hooks'
import type { MioRuntimeService } from '../../mio-runtime'
import { workspaceMethod } from './method-by-permission'

function webhooks(runtime: MioRuntimeService): WebhookHostService {
  const service = runtime.getWebhooks()
  if (!service) {
    throw new Error('webhooks_unavailable')
  }
  return service
}

// No CLI command or agent tool calls reveal, rotate or secret: keys stay out of transcripts. Owner
// scope can still reach them, as it can everything on this host.
export const WEBHOOK_METHODS = [
  workspaceMethod('webhooks.list', WebhooksList, async ({ botId }, { runtime }) => ({
    hooks: await webhooks(runtime).list(botId)
  })),
  workspaceMethod('webhooks.card', WebhookCard, async ({ hookId }, { runtime }) =>
    webhooks(runtime).card(hookId)
  ),
  workspaceMethod('webhooks.calls', WebhookCalls, async ({ hookId }, { runtime }) => ({
    calls: await webhooks(runtime).calls(hookId)
  })),
  workspaceMethod('webhooks.call', WebhookCallShow, async ({ hookId, callId }, { runtime }) =>
    webhooks(runtime).callText(hookId, callId)
  ),
  workspaceMethod('webhooks.check', WebhookCheck, async ({ hookId, filters }, { runtime }) =>
    webhooks(runtime).check(hookId, filters)
  ),
  workspaceMethod('webhooks.sample', WebhookSample, async ({ hookId, operationId }, { runtime }) =>
    webhooks(runtime).sample(hookId, operationId)
  ),
  // One hook per automation, so pausing either is the same. pending: the cloud hasn't confirmed yet.
  workspaceMethod('webhooks.pause', WebhookPause, async ({ hookId, paused }, { runtime }) => {
    const automation = webhooks(runtime).automationOf(hookId)
    await runtime.updateAutomation(automation.id, { enabled: !paused })
    return { paused, pending: await webhooks(runtime).lifecyclePending(hookId) }
  }),
  workspaceMethod('webhooks.delete', WebhookDelete, async ({ hookId }, { runtime }) => {
    // The cloud deletes the hook once nothing here lists its rule.
    await dropWebhookRule<Promise<unknown>>(webhooks(runtime).automationOf(hookId), {
      setTriggers: (id, on) => runtime.updateAutomation(id, { on }),
      remove: (id) => runtime.deleteAutomation(id)
    })
    return { removed: true, pending: await webhooks(runtime).lifecyclePending(hookId) }
  }),
  workspaceMethod('webhooks.reveal', WebhookReveal, async ({ hookId }, { runtime }) =>
    webhooks(runtime).reveal(hookId)
  ),
  workspaceMethod('webhooks.rotate', WebhookRotate, async ({ hookId, ...body }, { runtime }) =>
    webhooks(runtime).rotate(hookId, body)
  ),
  workspaceMethod('webhooks.secret', WebhookSecret, async (params, { runtime }) =>
    webhooks(runtime).setSecret(params)
  )
]
