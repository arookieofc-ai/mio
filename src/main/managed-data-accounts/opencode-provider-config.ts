import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { readPrivateWindowsCredentialFile } from '../../shared/secure-storage/windows-credential-file-io'
import { readLocalFileBounded } from '../filesystem/local-file-io/local-regular-file-read'
import { stageCredentialFile } from '../credentials/credential-file-io'
import {
  NewOpenCodeProvider,
  type OpenCodeProviderSave
} from '../../shared/rpc-contract/accounts/opencode-provider-params'

const OPENCODE_SCHEMA = 'https://opencode.ai/config.json'
const MAX_CONFIG_BYTES = 128 * 1024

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

async function readPrivateConfig(path: string): Promise<string> {
  const before = await lstat(path)
  if (!before.isFile() || before.nlink !== 1 || before.size > MAX_CONFIG_BYTES) {
    throw new Error('Invalid OpenCode provider file.')
  }
  if (process.platform === 'win32') {
    const bytes = await readPrivateWindowsCredentialFile(path, MAX_CONFIG_BYTES)
    if (!bytes) {
      throw new Error('Missing OpenCode provider file.')
    }
    return bytes.toString('utf8')
  }
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const file = await handle.stat()
    if (
      !file.isFile() ||
      file.ino !== before.ino ||
      file.dev !== before.dev ||
      file.nlink !== 1 ||
      file.uid !== process.getuid?.() ||
      (file.mode & 0o077) !== 0
    ) {
      throw new Error('Invalid OpenCode provider file permissions.')
    }
    return (await readLocalFileBounded(handle, MAX_CONFIG_BYTES, file.size)).toString('utf8')
  } finally {
    await handle.close()
  }
}

export async function readOpenCodeProvider(directory: string, id: string) {
  try {
    const contents = await readPrivateConfig(openCodeProviderPath(directory))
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
  if (
    !(await stageCredentialFile(openCodeProviderPath(directory), JSON.stringify(config, null, 2), {
      durable: true,
      requirePrivateWindowsFile: true
    }))
  ) {
    throw new Error('Could not restrict OpenCode configuration permissions.')
  }
}
