import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { ManagedDataAccountSummary } from '../../shared/agent-accounts/managed-account-types'

export type OpenCodeAccountCapture = {
  dbPath: string
  destination: string
  expected?: Pick<ManagedDataAccountSummary, 'label' | 'nativeIdentity'>
}

export const captureErrors = {
  identity: 'Sign in with the original OpenCode Console account.',
  conversations:
    'Use an isolated OpenCode login directory. Importing conversation databases is not supported.',
  multiple: 'Use an isolated directory with one active OpenCode account.',
  console: 'Expected an OpenCode Console login.',
  missing: 'OpenCode login did not save a supported credential.',
  format: 'Unsupported OpenCode credential format.',
  database: 'Unsupported OpenCode credential database.',
  unreadable: 'Could not verify the OpenCode login database.'
} as const

const captureResult = lazyZodSchema(() =>
  z.union([
    z.strictObject({
      integrations: z.array(z.string().min(1).max(256)).min(1).max(64),
      credentialKind: z.enum(['oauth', 'api'])
    }),
    z.strictObject({ error: z.enum(captureErrors) })
  ])
)

export type OpenCodeAccountCaptureResult = z.infer<typeof captureResult>

export function parseOpenCodeAccountCapture(value: unknown): OpenCodeAccountCaptureResult | null {
  return captureResult.safeParse(value).data ?? null
}

export function failedAccountCapture(): OpenCodeAccountCaptureResult {
  return { error: captureErrors.unreadable }
}
