import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

/** The previous miod on this data root died on this boot without releasing its instance lock. */
export const MiodUnexpectedExitSchema = lazyZodObject(() => ({
  pid: z.number().int().positive(),
  version: z.string().max(255),
  /** When the exited run took the lock. */
  acquiredAt: z.iso.datetime({ offset: true })
}))

export type MiodUnexpectedExit = z.infer<typeof MiodUnexpectedExitSchema>
