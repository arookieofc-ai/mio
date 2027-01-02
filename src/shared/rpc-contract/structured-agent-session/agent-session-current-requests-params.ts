import { z } from 'zod'
import { lazyStrictZodObject } from '../../schema/lazy-zod-schema'
import { SessionId } from './structured-agent-session-identifiers'

export const CurrentRequestsParams = lazyStrictZodObject(() => ({
  sessionId: SessionId,
  version: z.string().uuid(),
  cursor: z.number().int().nonnegative().optional()
}))
