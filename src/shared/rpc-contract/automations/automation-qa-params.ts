import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { requiredString } from '../rpc-param-primitives'

const QaAction = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('read') }),
    z.object({ type: z.literal('disable') }),
    z.object({
      type: z.literal('start'),
      command: requiredString('Missing QA command'),
      submit: z.boolean(),
      ai: z.boolean(),
      automatic: z.boolean()
    }),
    z.object({ type: z.literal('attach'), number: z.number().int().positive() }),
    z.object({
      type: z.literal('decide'),
      decision: z.enum(['accepted', 'manual', 'deferred', 'returned'])
    }),
    z.object({ type: z.literal('retry') })
  ])
)

export const AutomationQa = lazyZodSchema(() =>
  z.object({
    automationId: requiredString('Missing automation id'),
    runId: z.string().optional(),
    revision: z.number().int().nonnegative().optional(),
    action: QaAction
  })
)
