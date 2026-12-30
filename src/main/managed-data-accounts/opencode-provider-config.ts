import type { ManagedDataAccountStateFile } from './managed-data-account-state-file'
import {
  readPrivateProviderFile,
  writePrivateProviderFile
} from '../credentials/private-provider-file'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import {
  NewOpenCodeProvider,
  type OpenCodeProviderSave
} from '../../shared/rpc-contract/accounts/opencode-provider-params'

const OPENCODE_SCHEMA = 'https://opencode.ai/config.json'

const nativeConfig = lazyZodSchema(() =>
  z.strictObject({
    $schema: z.literal(OPENCODE_SCHEMA),
    model: z.string(),
    provider: z.record(
      z.string(),
      z.strictObject({
        name: z.string(),
        npm: z.enum(['@ai-sdk/openai-compatible', '@ai-sdk/google', '@ai-sdk/anthropic']),
        options: z.strictObject({ baseURL: z.string(), apiKey: z.string() }),
        models: z.record(z.string(), z.strictObject({ name: z.string() }))
      })
    )
  })
)

export function openCodeProviderId(accountId: string): string {
  return `mio-${accountId.slice(-12)}`
}

export function openCodeProviderPath(directory: string): string {
  return join(directory, 'opencode.json')
}

export async function readOpenCodeProvider(directory: string, id: string) {
  try {
    const contents = await readPrivateProviderFile(openCodeProviderPath(directory))
    const config = nativeConfig.parse(JSON.parse(contents))
    const providerId = openCodeProviderId(id)
    const provider = config.provider[providerId]
    const models = Object.keys(provider.models)
    const first = models.find((model) => config.model === `${providerId}/${model}`)
    if (!first || Object.keys(config.provider).length !== 1) {
      throw new Error('Invalid provider or default model.')
    }
    return NewOpenCodeProvider.parse({
      label: provider.name,
      baseUrl: provider.options.baseURL,
      apiKey: provider.options.apiKey,
      models: [first, ...models.filter((model) => model !== first)]
    })
  } catch {
    // Parser errors can quote the credential.
    throw new Error('Cannot read this OpenCode account configuration.')
  }
}

export async function writeOpenCodeProvider(
  directory: string,
  id: string,
  saved: z.infer<typeof NewOpenCodeProvider>,
  settings: OpenCodeProviderSave = saved
): Promise<void> {
  if (!settings.apiKey && saved.baseUrl !== settings.baseUrl) {
    throw new Error('Enter a new API key when changing the base URL.')
  }
  await writePrivateProviderFile(
    openCodeProviderPath(directory),
    openCodeConfig(
      id,
      {
        label: saved.label,
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey ?? saved.apiKey,
        models: settings.models
      },
      '@ai-sdk/openai-compatible'
    )
  )
}

export function openCodeConfig(
  id: string,
  settings: z.infer<typeof NewOpenCodeProvider>,
  npm: '@ai-sdk/openai-compatible' | '@ai-sdk/anthropic' | '@ai-sdk/google'
): string {
  const providerId = openCodeProviderId(id)
  const config = {
    $schema: OPENCODE_SCHEMA,
    model: `${providerId}/${settings.models[0]}`,
    provider: {
      [providerId]: {
        name: settings.label,
        npm,
        options: { baseURL: settings.baseUrl, apiKey: settings.apiKey },
        models: Object.fromEntries(settings.models.map((name) => [name, { name }]))
      }
    }
  }
  return JSON.stringify(config, null, 2)
}

export async function saveOpenCodeProvider(
  stateFile: ManagedDataAccountStateFile,
  settings: OpenCodeProviderSave,
  notifyChanged: () => void
) {
  if ('label' in settings) {
    return stateFile.register(
      'opencode',
      settings.label,
      async (directory, id) => {
        await writeOpenCodeProvider(directory, id, settings)
        return { integrations: [openCodeProviderId(id)], openCodeProvider: true }
      },
      settings.preserveSelection
    )
  }
  const state = stateFile.read('opencode')
  const { account, directory } = stateFile.requireOpenCodeProvider(settings.accountId, state)
  if (account.apiServiceId) {
    throw new Error('Edit this configuration in API services.')
  }
  const saved = await readOpenCodeProvider(directory, account.id)
  await writeOpenCodeProvider(directory, account.id, saved, settings)
  notifyChanged()
  return state
}
