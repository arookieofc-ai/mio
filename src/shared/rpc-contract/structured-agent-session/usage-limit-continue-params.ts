import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const CancelUsageLimitContinueParams = lazyZodSchema(() =>
  z
    .object({
      sessionId: z.string().min(1),
      turnItemId: z.string().min(1),
      resetsAt: z.number().finite()
    })
    .strict()
)

const AccountSwitchProvider = lazyZodSchema(() => z.enum(['claude', 'codex', 'antigravity']))

export const ListUsageLimitContinuesParams = lazyZodSchema(() =>
  z.object({ provider: AccountSwitchProvider }).strict()
)

export const ResumeUsageLimitContinueParams = lazyZodSchema(() =>
  z
    .object({
      sessionId: z.string().min(1),
      provider: AccountSwitchProvider,
      switchedAt: z.number().finite().nonnegative(),
      cutId: z.string().min(1)
    })
    .strict()
)
