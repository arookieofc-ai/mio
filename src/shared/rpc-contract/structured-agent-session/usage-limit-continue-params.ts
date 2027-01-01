import { z } from 'zod'
import { lazyStrictZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

export const CancelUsageLimitContinueParams = lazyStrictZodObject(() => ({
  sessionId: z.string().min(1),
  turnItemId: z.string().min(1),
  resetsAt: z.number().finite()
}))

const AccountSwitchProvider = lazyZodSchema(() => z.enum(['claude', 'codex', 'antigravity']))

export const ListUsageLimitContinuesParams = lazyStrictZodObject(() => ({
  provider: AccountSwitchProvider
}))

export const ResumeUsageLimitContinueParams = lazyStrictZodObject(() => ({
  sessionId: z.string().min(1),
  provider: AccountSwitchProvider,
  switchedAt: z.number().finite().nonnegative(),
  cutId: z.string().min(1)
}))
