import { z } from 'zod'
import { lazyStrictZodObject } from '../../schema/lazy-zod-schema'

export const JiraFavouriteFilterParams = lazyStrictZodObject(() => ({
  siteId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .refine((siteId) => siteId !== 'all')
}))
