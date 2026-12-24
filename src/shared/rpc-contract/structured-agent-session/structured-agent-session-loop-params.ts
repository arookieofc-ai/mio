import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  AGENT_SESSION_LOOP_MAX_INTERVAL_MS,
  AGENT_SESSION_LOOP_MIN_INTERVAL_MS
} from '../../agent-session/session-loops/agent-session-loop-types'
import { SessionId } from './structured-agent-session-identifiers'

const LoopId = lazyZodSchema(() => z.string().min(1).max(128))

export const AgentSessionLoopParams = lazyZodSchema(() =>
  z
    .object({
      sessionId: SessionId,
      operation: z.discriminatedUnion('action', [
        z.object({ action: z.literal('list') }).strict(),
        z
          .object({
            action: z.literal('create'),
            prompt: z.string().trim().min(1),
            intervalMs: z
              .number()
              .int()
              .min(AGENT_SESSION_LOOP_MIN_INTERVAL_MS)
              .max(AGENT_SESSION_LOOP_MAX_INTERVAL_MS)
          })
          .strict(),
        z
          .object({ action: z.literal('edit'), loopId: LoopId, prompt: z.string().trim().min(1) })
          .strict(),
        z.object({ action: z.literal('pause'), loopId: LoopId.optional() }).strict(),
        z.object({ action: z.literal('resume'), loopId: LoopId.optional() }).strict(),
        z.object({ action: z.literal('stop'), loopId: LoopId.optional() }).strict()
      ])
    })
    .strict()
)

export const AgentSessionLoopSubscribeParams = lazyZodSchema(() =>
  z
    .object({
      sessionId: SessionId
    })
    .strict()
)
