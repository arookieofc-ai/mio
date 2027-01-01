import * as z from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

export const OrcaImportInspectParams = lazyZodSchema(() =>
  z
    .object({
      sourceDir: z.string().min(1).optional(),
      profileId: z.string().min(1).optional()
    })
    .optional()
)

export const OrcaImportApplyParams = lazyZodObject(() => ({
  sourceDir: z.string().min(1).optional(),
  profileId: z.string().min(1).optional(),
  categories: z.object({
    settings: z.boolean().optional(),
    ui: z.boolean().optional(),
    keybindings: z.boolean().optional(),
    workspaces: z.boolean().optional(),
    sshTargets: z.boolean().optional()
  })
}))
