import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const AddClaudeAccountParams = lazyZodObject(() => ({
  runtime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullish(),
  copyLink: z.boolean().optional()
}))

export const ReauthenticateClaudeAccountParams = lazyZodObject(() => ({
  accountId: z.string().min(1, 'Missing accountId'),
  copyLink: z.boolean().optional()
}))

export const AddCodexAccountParams = lazyZodObject(() => ({
  runtime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullish()
}))

export const ReauthenticateCodexAccountParams = lazyZodObject(() => ({
  accountId: z.string().min(1, 'Missing accountId'),
  activateIfSelectionWasEmpty: z.boolean().optional()
}))
