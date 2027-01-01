import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

/** A window reports wsl.exe's not-registered refusal; the host confirms it with the registry. */
export const ConfirmUnregisteredWslDistroParams = lazyZodObject(() => ({
  distro: z.string().trim().min(1)
}))
