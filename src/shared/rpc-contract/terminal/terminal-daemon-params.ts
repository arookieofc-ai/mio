import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const TerminalDaemonRestartSeveredParams = lazyZodObject(() => ({
  pid: z.number().int().positive(),
  linuxStartTicks: z.string().min(1).max(32),
  bootId: z.string().min(1).max(64)
}))
