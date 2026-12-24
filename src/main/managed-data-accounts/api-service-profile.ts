import { createHash } from 'node:crypto'
import { lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { readNodeFileWithinLimit } from '../../shared/file-content/node-bounded-file-reader'
import { protocolRoot } from '../providers/accounts/provider-model-request'
import { stringify } from 'smol-toml'
import type { z } from 'zod'
import type { ApiProtocol } from '../../shared/rpc-contract/accounts/api-service'
import type { NewOpenCodeProvider } from '../../shared/rpc-contract/accounts/opencode-provider-params'
import type {
  ManagedDataAccountSummary,
  NativeCliAccountProvider
} from '../../shared/agent-accounts/managed-account-types'
import {
  readPrivateProviderFile,
  writePrivateProviderFile
} from '../credentials/private-provider-file'
import type { ManagedDataAccountStateFile } from './managed-data-account-state-file'
import { nativeApiFiles } from './native-cli-credentials'
import {
  openCodeConfig,
  openCodeProviderId,
  openCodeProviderPath
} from './opencode-provider-config'

type Settings = z.infer<typeof NewOpenCodeProvider>
export type ServiceProfile = {
  provider: 'opencode' | NativeCliAccountProvider
  serviceId: string
  protocol: ApiProtocol
  existingOnly?: true
  settings: Settings
}

function agentConfig(id: string, { provider, protocol, settings }: ServiceProfile): string {
  const { apiKey, models } = settings
  const root = settings.baseUrl.replace(/\/+$/, '')
  const anthropic = protocol === 'anthropic'
  const baseUrl = protocolRoot(protocol, root)
  if (provider === 'opencode') {
    const npm = anthropic
      ? '@ai-sdk/anthropic'
      : protocol === 'gemini'
        ? '@ai-sdk/google'
        : '@ai-sdk/openai-compatible'
    return openCodeConfig(id, { ...settings, baseUrl }, npm)
  }
  const name = openCodeProviderId(id)
  if (provider === 'copilot') {
    return JSON.stringify(
      {
        providers: [
          {
            name,
            type: anthropic ? 'anthropic' : 'openai',
            baseUrl: anthropic ? root.replace(/\/v1$/, '') : root,
            apiKey,
            ...(protocol === 'responses' ? { wireApi: 'responses' } : {})
          }
        ],
        models: models.map((model) => ({ id: model, provider: name }))
      },
      null,
      2
    )
  }
  const backend = anthropic ? 'messages' : protocol === 'chat' ? 'chat_completions' : 'responses'
  return stringify({
    model: Object.fromEntries(
      models.map((model) => [
        `${name}/${model}`,
        {
          model,
          name: model,
          base_url: baseUrl,
          api_key: apiKey,
          api_backend: backend
        }
      ])
    )
  })
}

const MAX_PROFILE_BYTES = 16 * 1024 * 1024

function profileDigest(text: string | Buffer): string {
  return createHash('sha256').update(text).digest('hex')
}

export async function assertServiceProfile(
  file: string,
  account: ManagedDataAccountSummary,
  wsl = false
): Promise<void> {
  if (!account.apiServiceId) {
    return
  }
  const contents = wsl
    ? (await readNodeFileWithinLimit(file, MAX_PROFILE_BYTES, { regularFileOnly: true })).buffer
    : await readPrivateProviderFile(file, MAX_PROFILE_BYTES)
  if (account.credentialKind !== 'api' || profileDigest(contents) !== account.apiConfigDigest) {
    throw new Error('The agent configuration was edited outside Mio.')
  }
}

async function profileFile(directory: string, provider: ServiceProfile['provider']) {
  if (provider === 'opencode') {
    return openCodeProviderPath(directory)
  }
  const home = join(directory, 'home')
  await mkdir(home, { recursive: true, mode: 0o700 })
  if (!(await lstat(home)).isDirectory()) {
    throw new Error('Invalid account directory.')
  }
  return join(home, nativeApiFiles[provider])
}

export async function applyServiceProfile(
  stateFile: ManagedDataAccountStateFile,
  profile: ServiceProfile
): Promise<boolean> {
  const { provider, serviceId, settings } = profile
  const state = stateFile.read(provider)
  const existing = state.accounts.find((item) => item.apiServiceId === serviceId)
  if (!existing) {
    if (profile.existingOnly) {
      return false
    }
    await stateFile.register(
      provider,
      settings.label,
      async (directory, id) => {
        const contents = agentConfig(id, profile)
        await writePrivateProviderFile(
          await profileFile(directory, provider),
          contents,
          MAX_PROFILE_BYTES
        )
        return {
          apiServiceId: serviceId,
          apiConfigDigest: profileDigest(contents),
          integrations: [provider === 'opencode' ? openCodeProviderId(id) : provider],
          openCodeProvider: provider === 'opencode' ? true : undefined,
          credentialKind: 'api'
        }
      },
      true
    )
    return true
  }
  const { directory } = stateFile.requireAccount(provider, existing.id, state)
  const file = await profileFile(directory, provider)
  const previous = await readPrivateProviderFile(file, MAX_PROFILE_BYTES)
  if (existing.credentialKind !== 'api' || profileDigest(previous) !== existing.apiConfigDigest) {
    throw new Error('The agent configuration was edited outside Mio.')
  }
  const next = agentConfig(existing.id, profile)
  if (previous === next && existing.label === settings.label) {
    return true
  }
  await writePrivateProviderFile(file, next, MAX_PROFILE_BYTES, previous)
  const updated: ManagedDataAccountSummary = {
    ...existing,
    label: settings.label,
    apiConfigDigest: profileDigest(next)
  }
  try {
    stateFile.persist(provider, {
      ...state,
      accounts: state.accounts.map((row) => (row.id === existing.id ? updated : row))
    })
  } catch (error) {
    const published = stateFile.read(provider).accounts.find((row) => row.id === existing.id)
    if (
      published?.apiConfigDigest === existing.apiConfigDigest &&
      (await readPrivateProviderFile(file, MAX_PROFILE_BYTES)) === next
    ) {
      await writePrivateProviderFile(file, previous, MAX_PROFILE_BYTES, next)
    }
    throw error
  }
  return true
}
