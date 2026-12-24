import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { MagpieSelection, MagpieAccountImportItem } from './magpie-account-import'
import {
  OpenCodeProviderLabel,
  OpenCodeProviderSettings,
  ProviderApiKey,
  ProviderModelId
} from './opencode-provider-params'

export const apiProtocols = ['responses', 'anthropic', 'chat', 'gemini'] as const
export type ApiProtocol = (typeof apiProtocols)[number]
export const apiAgents = ['codex', 'claude', 'opencode', 'copilot', 'grok'] as const
export type ApiAgent = (typeof apiAgents)[number]

export const protocolAgents: Record<ApiProtocol, readonly ApiAgent[]> = {
  responses: ['codex', 'grok', 'copilot'],
  anthropic: ['claude', 'grok', 'copilot', 'opencode'],
  chat: ['opencode', 'grok', 'copilot'],
  gemini: ['opencode']
}

export const ApiServiceFields = lazyZodSchema(() =>
  z.strictObject({
    label: OpenCodeProviderLabel,
    endpoints: z
      .partialRecord(z.enum(apiProtocols), OpenCodeProviderSettings.shape.baseUrl)
      .refine((value) => Object.keys(value).length > 0),
    models: z.array(ProviderModelId).max(1024)
  })
)

export const ApiServiceKey = lazyZodSchema(() =>
  z.strictObject({
    id: z.uuid(),
    label: OpenCodeProviderLabel,
    protocol: z.enum(apiProtocols).optional()
  })
)

export const ApiServiceRef = lazyZodSchema(() =>
  z.strictObject({ id: z.uuid(), revision: z.uuid() })
)

export const ApiServiceSummary = lazyZodSchema(() =>
  ApiServiceFields.extend({
    ...ApiServiceRef.shape,
    keys: z.array(ApiServiceKey).min(1).max(128),
    canRestore: z.boolean()
  })
)
export type ApiServiceSummary = z.infer<typeof ApiServiceSummary>

export const ApiServiceBinding = lazyZodSchema(() =>
  z.strictObject({
    agent: z.enum(apiAgents),
    protocol: z.enum(apiProtocols),
    keyId: z.uuid()
  })
)

export const ApiServiceAction = lazyZodSchema(() => {
  const endpoint = ApiServiceRef.extend({ protocol: z.enum(apiProtocols), keyId: z.uuid() })
  return z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('list') }),
    z.strictObject({ action: z.literal('import'), selection: MagpieSelection }),
    ApiServiceFields.extend({
      action: z.literal('save'),
      previous: ApiServiceRef.optional(),
      keys: z
        .array(
          z.union([
            z.strictObject({ id: z.uuid(), label: OpenCodeProviderLabel }),
            z.strictObject({
              apiKey: ProviderApiKey,
              label: OpenCodeProviderLabel,
              protocol: z.enum(apiProtocols).optional()
            })
          ])
        )
        .min(1)
        .max(128)
    }),
    ApiServiceRef.extend({ action: z.literal('remove') }),
    ApiServiceRef.extend({ action: z.literal('restore') }),
    endpoint.extend({ action: z.literal('models') }),
    endpoint.extend({ action: z.literal('test'), model: ProviderModelId }),
    endpoint.extend({ action: z.literal('detect'), model: ProviderModelId }),
    endpoint.extend({
      action: z.literal('apply'),
      agent: z.enum(apiAgents),
      existingOnly: z.literal(true).optional()
    })
  ])
})
export type ApiServiceAction = z.infer<typeof ApiServiceAction>

export const ApiServiceReply = lazyZodSchema(() =>
  z.strictObject({
    services: z.array(ApiServiceSummary).max(256).optional(),
    serviceId: z.uuid().optional(),
    restoredAgents: z.array(z.enum(apiAgents)).optional(),
    failedAgents: z.array(z.enum(apiAgents)).optional(),
    items: z.array(MagpieAccountImportItem).optional(),
    ignored: z.number().int().nonnegative().optional(),
    models: z.array(ProviderModelId).max(1024).optional(),
    protocols: z.array(z.enum(apiProtocols)).max(4).optional()
  })
)
export type ApiServiceReply = z.infer<typeof ApiServiceReply>
