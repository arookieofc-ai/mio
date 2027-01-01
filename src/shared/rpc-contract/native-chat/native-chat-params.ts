import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'
import type { AgentType } from '../../agent-status/contracts/agent-status-types'
import { requiredString } from '../rpc-param-primitives'

// Expose the same transcript readers over RPC for paired mobile/web native chat.

export const NativeChatSession = lazyZodObject(() => ({
  agent: requiredString('Missing agent').transform((v) => v as AgentType),
  sessionId: requiredString('Missing session id'),
  // Clamp history windows so paging past the cap stops cleanly instead of failing “load earlier”.
  limit: z
    .number()
    .int()
    .positive()
    .transform((value) => Math.min(value, MOBILE_NATIVE_CHAT_MAX_WINDOW))
    .optional(),
  // Use the same cleanup token for registration/unsubscribe; absent retains legacy agent:sessionId keys.
  subscriptionId: z.string().min(1).optional(),
  // Hook transcript paths locate files when provider session IDs no longer name them; optional for old clients.
  transcriptPath: z.string().min(1).optional(),
  // Gate pending snapshots: legacy clients mistake them for settled empty history and overwrite retention/unblock drafts.
  capabilities: z
    .object({
      transcriptPending: z.literal(1).optional(),
      transcriptSourceOrder: z.literal(1).optional()
    })
    .optional(),
  beforeOffset: z.number().int().nonnegative().optional(),
  // The newest row the client holds; a value this host can't read means no resume, not a failed subscribe.
  resumeAfter: z
    .object({
      id: z.string().min(1),
      transcriptOrder: z.number(),
      timestamp: z.number().nullable()
    })
    .optional()
    .catch(undefined)
}))

export type NativeChatResumePoint = NonNullable<z.infer<typeof NativeChatSession>['resumeAfter']>

export const NativeChatUnsubscribe = lazyZodObject(() => ({
  subscriptionId: z.string().min(1).optional()
}))

export const MOBILE_NATIVE_CHAT_MAX_WINDOW = 2000
