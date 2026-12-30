import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

function validBaseUrl(value: string): boolean {
  if (!/^https?:\/\/[^\s{}\\?#]+$/i.test(value) || !URL.canParse(value)) {
    return false
  }
  const url = new URL(value)
  return (
    !url.username &&
    !url.password &&
    (url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
}

// OpenCode expands file and environment references in config strings.
export const OpenCodeProviderLabel = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^{}\p{Cc}]+$/u)
)

export const ProviderModelId = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .max(256)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_.:@+/-]*$/)
    .refine((id) => id !== 'constructor' && id !== 'prototype')
)

export const OpenCodeProviderSettings = lazyZodSchema(() =>
  z.strictObject({
    baseUrl: z.string().trim().max(2048).refine(validBaseUrl),
    models: z.array(ProviderModelId).min(1).max(1024)
  })
)

export const OpenCodeProviderReadParams = lazyZodSchema(() =>
  z.strictObject({ accountId: z.uuid() })
)

export const ApiProvider = lazyZodSchema(() => z.enum(['claude', 'codex']))

export const ApiProviderGetParams = lazyZodSchema(() =>
  OpenCodeProviderReadParams.extend({ provider: ApiProvider })
)

export const ProviderApiKey = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[\x21-\x7e]+$/)
    .refine((key) => !/[{}]/.test(key))
)

export const ProviderModelRequest = lazyZodSchema(() =>
  OpenCodeProviderSettings.pick({ baseUrl: true }).extend({
    provider: z.enum(['codex', 'claude', 'opencode']),
    apiKey: ProviderApiKey
  })
)
export type ProviderModelRequest = z.infer<typeof ProviderModelRequest>

export const NewOpenCodeProvider = lazyZodSchema(() =>
  OpenCodeProviderSettings.extend({ label: OpenCodeProviderLabel, apiKey: ProviderApiKey })
)

export const OpenCodeProviderSaveParams = lazyZodSchema(() =>
  z.union([
    NewOpenCodeProvider.extend({ preserveSelection: z.literal(true).optional() }),
    OpenCodeProviderSettings.extend({
      accountId: z.uuid(),
      apiKey: ProviderApiKey.optional()
    })
  ])
)

export type ApiProvider = z.infer<typeof ApiProvider>
export type OpenCodeProviderSettings = z.infer<typeof OpenCodeProviderSettings>
export type OpenCodeProviderSave = z.infer<typeof OpenCodeProviderSaveParams>
