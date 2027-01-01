import { z } from 'zod'
import { lazyStrictZodObject } from '../../schema/lazy-zod-schema'

export const SkipAsyncQuestionsParams = lazyStrictZodObject(() => ({
  sessionId: z.string().min(1),
  /** The newest question row the card showed; it and every earlier question are skipped. */
  itemId: z.string().min(1).max(512)
}))
