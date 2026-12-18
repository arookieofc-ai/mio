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
        npm: z.literal('@ai-sdk/openai-compatible'),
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
  const providerId = openCodeProviderId(id)
  const config = {
    $schema: OPENCODE_SCHEMA,
    model: `${providerId}/${settings.models[0]}`,
    provider: {
      [providerId]: {
        name: saved.label,
        npm: '@ai-sdk/openai-compatible',
        options: { baseURL: settings.baseUrl, apiKey: settings.apiKey ?? saved.apiKey },
        models: Object.fromEntries(settings.models.map((name) => [name, { name }]))
      }
    }
  }
  await writePrivateProviderFile(openCodeProviderPath(directory), JSON.stringify(config, null, 2))
}
