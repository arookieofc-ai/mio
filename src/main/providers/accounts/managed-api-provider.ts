import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import { WSL_API_PROVIDER_HELPER_FILENAME } from '../../../shared/remote-runtime/miod-distribution/remote-bundle-artifacts'
import {
  OpenCodeProviderSettings,
  ProviderModelId,
  type ProviderModelRequest,
  type ApiProvider,
  type OpenCodeProviderSave
} from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { runWslGuestNodeHelper } from '../../wsl/execution/wsl-guest-node-helper'
import { assertApiProviderReady, getApiProvider, writeApiProvider } from './native-api-provider'

export type ApiProviderSource = { magpieSourceId: string } | { apiServiceId: string; label: string }

export function newApiAccountMetadata(email: string, source?: ApiProviderSource) {
  const owner = source && 'apiServiceId' in source ? { apiServiceId: source.apiServiceId } : source
  const now = Date.now()
  return {
    ...owner,
    email,
    apiAccount: true as const,
    createdAt: now,
    updatedAt: now,
    lastAuthenticatedAt: now
  }
}

export function apiAccountUpdater<T extends { id: string; email: string; apiServiceId?: string }>(
  account: T,
  source?: ApiProviderSource
): (current: T) => T {
  const service = source && 'apiServiceId' in source ? source : undefined
  if (account.apiServiceId !== service?.apiServiceId) {
    throw new Error('Edit this configuration in API services.')
  }
  return (current) =>
    current.id === account.id
      ? { ...current, email: service?.label ?? current.email, updatedAt: Date.now() }
      : current
}

export async function requestWslProviderModels(
  distro: string,
  request: ProviderModelRequest
): Promise<string[]> {
  const response = await runWslGuestNodeHelper({
    distro,
    helperFilename: WSL_API_PROVIDER_HELPER_FILENAME,
    helperLabel: 'API model list',
    helperArgs: ['models', request.provider, distro],
    input: JSON.stringify(request),
    timeoutMs: 30_000
  })
  return ProviderModelId.array().max(1024).parse(JSON.parse(response))
}

/** Generate credentials, commands and absolute model paths on the OS that runs the agent. */
export function managedApiProvider(provider: ApiProvider, home: string, accountId: string) {
  const guest = parseWslUncPath(home)
  if (!guest) {
    return {
      read: () => getApiProvider(provider, home),
      save: (settings: OpenCodeProviderSave) => writeApiProvider(provider, home, settings),
      assertReady: () => assertApiProviderReady(provider, home)
    }
  }
  const run = (operation: 'read' | 'save' | 'check', settings?: OpenCodeProviderSave) =>
    runWslGuestNodeHelper({
      distro: guest.distro,
      helperFilename: WSL_API_PROVIDER_HELPER_FILENAME,
      helperLabel: 'API account',
      helperArgs: [operation, provider, guest.distro, accountId, guest.linuxPath],
      input: settings && JSON.stringify(settings),
      timeoutMs: 30_000
    })
  return {
    read: async () => OpenCodeProviderSettings.parse(JSON.parse(await run('read'))),
    save: async (settings: OpenCodeProviderSave) => {
      await run('save', settings)
    },
    assertReady: async () => {
      await run('check')
    }
  }
}
