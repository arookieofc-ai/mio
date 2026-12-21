import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const MagpieAccountImportItem = lazyZodSchema(() =>
  z.object({
    id: z.uuid(),
    agent: z.string().max(100),
    label: z.string().max(320),
    destination: z.enum(['codex', 'claude', 'opencode', 'devin']).optional(),
    kind: z.enum(['login', 'plugin-key']).optional(),
    status: z.enum(['imported', 'skipped', 'failed', 'ignored']),
    needsSignIn: z.boolean()
  })
)

export type MagpieAccountImportItem = z.infer<typeof MagpieAccountImportItem>

export type MagpieAccountImportResult = {
  items: MagpieAccountImportItem[]
  imported: number
  skipped: number
  failed: number
  ignored: number
}
