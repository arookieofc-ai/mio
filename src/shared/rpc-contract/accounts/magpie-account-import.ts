import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const MagpieSelection = lazyZodSchema(() =>
  z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('preview') }),
    z.strictObject({
      mode: z.literal('import'),
      ids: z
        .array(z.string().regex(/^[0-9a-f]{64}$/))
        .min(1)
        .max(1024)
    })
  ])
)

export type MagpieSelection = z.infer<typeof MagpieSelection>

export const MagpieAccountImportItem = lazyZodSchema(() =>
  z.object({
    id: z.union([z.uuid(), z.string().regex(/^[0-9a-f]{64}$/)]),
    agent: z.string().max(100),
    label: z.string().max(320),
    destination: z
      .enum(['codex', 'claude', 'opencode', 'devin', 'copilot', 'grok', 'gemini'])
      .optional(),
    kind: z.enum(['login', 'plugin-key']).optional(),
    status: z.enum(['available', 'imported', 'skipped', 'failed', 'ignored']),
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
