import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

/** A window reports wsl.exe's not-registered refusal; the host confirms it with the registry. */
export const ConfirmUnregisteredWslDistroParams = lazyZodSchema(() =>
  z.object({
    distro: z.string().trim().min(1)
  })
)
