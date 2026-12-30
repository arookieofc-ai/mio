import { lazyZodSchema } from '../../../schema/lazy-zod-schema'
import * as z from 'zod'

import { canonicalAgentSessionAccountId } from '../../lifecycle/accounts/agent-session-account-home'

export { canonicalAgentSessionAccountId }

export function canonicalAgentSessionAccountSelection(
  selection: AgentSessionAccountSelection | undefined
): AgentSessionAccountSelection | undefined {
  if (selection === undefined) {
    return undefined
  }
  const accountId = canonicalAgentSessionAccountId(selection.accountId)
  return accountId === undefined ? undefined : { accountId }
}

/** Freeze choices on acceptance; permission stays a launch setting. Strip unknown keys from free-form send/saved options. */
export const AgentSessionExecutionOptionsSchema = lazyZodSchema(() =>
  z.object({
    model: z.string().min(1).max(256).optional(),
    effort: z.string().min(1).max(64).optional(),
    personality: z.string().min(1).max(64).optional(),
    fastMode: z.enum(['true', 'false']).optional(),
    serviceTier: z.string().min(1).max(64).optional(),
    interactionMode: z.enum(['default', 'plan']).optional()
  })
)

export type AgentSessionExecutionOptions = z.infer<typeof AgentSessionExecutionOptionsSchema>

/** The one read of a message's `options` record, from a send or a saved row. */
export function readAgentSessionExecutionOptions(
  value: unknown
): AgentSessionExecutionOptions | null {
  const parsed = AgentSessionExecutionOptionsSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

/** Exact picker domain; personality remains host-captured. */
export const AgentSessionSelectionSchema = lazyZodSchema(() =>
  AgentSessionExecutionOptionsSchema.omit({
    personality: true
  }).strict()
)

/** Explicit saved account for a chat action; omitted keeps the host's existing default route. */
export const AgentSessionAccountSelectionSchema = lazyZodSchema(() =>
  z
    .object({
      accountId: z
        .string()
        .max(200)
        .refine((value) => canonicalAgentSessionAccountId(value) !== undefined)
        .nullable()
    })
    .strict()
)

export type AgentSessionAccountSelection = z.infer<typeof AgentSessionAccountSelectionSchema>
