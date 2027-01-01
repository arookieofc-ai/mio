import * as z from 'zod'
import { BotAutomationViewSchema } from '../../../src/shared/bots/bot-activity-schema'
import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

// The bot's automations come composed with its Activity; these are the phone's two writes.
export const automationRunNow = deferredRpc.requireResultOrThrowMessage({
  name: 'automation.run-now',
  method: 'automation.runNow',
  read: rpcResultVariant('automation-run-started', z.unknown())
})

export const automationSetEnabled = deferredRpc.requireResultOrThrowMessage({
  name: 'automation.set-enabled',
  method: 'automation.update',
  read: rpcResultVariant(
    'automation-enabled-set',
    z.looseObject({ automation: BotAutomationViewSchema })
  )
})
