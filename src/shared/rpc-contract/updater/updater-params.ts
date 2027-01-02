import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const UpdaterCheckParams = lazyZodObject(() => ({
  includePrerelease: z.boolean().optional(),
  includePerfPrerelease: z.boolean().optional(),
  ignoreUpdateDelay: z.boolean().optional()
}))
