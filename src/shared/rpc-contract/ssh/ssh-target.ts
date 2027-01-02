import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const SshTarget = lazyZodObject(() => ({
  targetId: z.string().min(1)
}))
