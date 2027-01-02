import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const TerminalKillFencedParams = lazyZodObject(() => ({
  id: z.string().min(1).max(512),
  expectedIncarnationId: z.string().min(1).max(512),
  requireNoAgentOwner: z.boolean(),
  requireUnattached: z.boolean(),
  switchCondition: z
    .object({
      token: z.string().min(1).max(512),
      remainingMs: z.number(),
      ownedSpawn: z.literal(true).optional(),
      claimGeneration: z.string().max(256).optional()
    })
    .optional()
}))

export const TerminalDaemonKillOneParams = lazyZodObject(() => ({
  sessionId: z.string().min(1).max(512)
}))
