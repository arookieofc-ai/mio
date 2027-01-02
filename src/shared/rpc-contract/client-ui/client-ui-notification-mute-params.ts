import { z } from 'zod'
import { lazyStrictZodObject } from '../../schema/lazy-zod-schema'

export const UiSetWorkspaceNotificationMuted = lazyStrictZodObject(() => ({
  worktreeId: z.string().min(1),
  muted: z.boolean()
}))
