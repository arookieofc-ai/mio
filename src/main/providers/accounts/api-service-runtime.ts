import { join } from 'node:path'
import { recordServiceBinding } from './api-service-store'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { accountDistroKey } from '../../../shared/agent-accounts/runtime-selection'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { WSL_API_PROVIDER_HELPER_FILENAME } from '../../../shared/remote-runtime/miod-distribution/remote-bundle-artifacts'
import type { ApiServiceParams } from '../../../shared/rpc-contract/accounts/accounts-params'
import {
  ApiServiceBinding,
  ApiServiceReply,
  protocolAgents
} from '../../../shared/rpc-contract/accounts/api-service'
import { NewOpenCodeProvider } from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { isRecord } from '../../../shared/validation/is-record'
import { getManagedDataAccountService } from '../../managed-data-accounts/service'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import { getMainHttpClient } from '../../network/http-client'
import type { RuntimeAccountServices } from '../../runtime/agent-session/environment/runtime-account-snapshots'
import { runWslGuestNodeHelper } from '../../wsl/execution/wsl-guest-node-helper'
import { runApiServiceAction } from './api-service-operations'
import { accountMatchesTarget } from './magpie-api-provider-import-service'

type ApiServiceAccounts = {
  [P in 'claudeAccounts' | 'codexAccounts']: Pick<
    RuntimeAccountServices[P],
    'listAccounts' | 'saveApiProvider'
  >
}

const operations = new Map<string, Promise<void>>()

async function dispatch(
  { target, request }: ApiServiceParams,
  operation: 'services' | 'record-binding' = 'services'
): Promise<unknown> {
  if (target.runtime === 'host') {
    const root = getAppEnvironment().getPath('userData')
    if (operation === 'record-binding' && request.action === 'apply') {
      return recordServiceBinding(join(root, 'api-services'), request)
    }
    return runApiServiceAction(root, request, getManagedDataAccountService, (url, init) =>
      getMainHttpClient().fetch(url, init)
    )
  }
  const output = await runWslGuestNodeHelper({
    distro: target.wslDistro,
    helperFilename: WSL_API_PROVIDER_HELPER_FILENAME,
    helperLabel: 'API services',
    helperArgs: [operation, 'api', target.wslDistro],
    input: JSON.stringify(request),
    timeoutMs: 90_000,
    maxOutputBytes: 16 * 1024 * 1024
  })
  return JSON.parse(output)
}

async function execute(
  services: ApiServiceAccounts,
  params: ApiServiceParams
): Promise<ApiServiceReply> {
  const { target, request } = params
  if (request.action === 'remove') {
    for (const service of [services.codexAccounts, services.claudeAccounts]) {
      const state = await service.listAccounts()
      if (
        state.accounts.some(
          (row) => row.apiServiceId === request.id && accountMatchesTarget(row, target)
        )
      ) {
        throw new Error('Remove the synced agent configuration first.')
      }
    }
  }
  const result = await dispatch(params)
  if (request.action === 'restore' && isRecord(result)) {
    const { bindings, ...reply } = result
    const response = ApiServiceReply.safeParse(reply)
    const targets = ApiServiceBinding.array()
      .max(5)
      .safeParse(bindings ?? [])
    if (!response.success || !targets.success) {
      throw new Error('Invalid API service response.')
    }
    const restored = response.data
    const service = restored.services?.find((item) => item.id === request.id)
    if (!service) {
      throw new Error('Missing restored provider.')
    }
    restored.restoredAgents = []
    restored.failedAgents = []
    for (const binding of targets.data) {
      try {
        const applied = await execute(services, {
          target,
          request: {
            action: 'apply',
            id: service.id,
            revision: service.revision,
            ...binding,
            existingOnly: true
          }
        })
        if (applied.serviceId) {
          restored.restoredAgents.push(binding.agent)
        }
      } catch {
        restored.failedAgents.push(binding.agent)
      }
    }
    return restored
  }
  if (request.action !== 'apply' || (request.agent !== 'claude' && request.agent !== 'codex')) {
    const reply = ApiServiceReply.safeParse(result)
    if (!reply.success) {
      throw new Error('Invalid API service response.')
    }
    return reply.data
  }
  const settings = NewOpenCodeProvider.safeParse(isRecord(result) && result.settings)
  if (!settings.success || !protocolAgents[request.protocol].includes(request.agent)) {
    throw new Error('Invalid API profile.')
  }
  const service = request.agent === 'claude' ? services.claudeAccounts : services.codexAccounts
  const state = await service.listAccounts()
  const existing = state.accounts.find(
    (item) =>
      item.apiAccount && item.apiServiceId === request.id && accountMatchesTarget(item, target)
  )
  if (request.existingOnly && !existing) {
    return {}
  }
  const { baseUrl, apiKey, models } = settings.data
  await service.saveApiProvider(
    existing
      ? { accountId: existing.id, baseUrl, apiKey, models }
      : { ...settings.data, preserveSelection: true },
    target,
    { apiServiceId: request.id, label: settings.data.label }
  )
  await dispatch(params, 'record-binding')
  return { serviceId: request.id }
}

export function manageApiServices(services: ApiServiceAccounts, params: ApiServiceParams) {
  const { target, request } = params
  if (
    request.action === 'models' ||
    request.action === 'detect' ||
    request.action === 'test' ||
    request.action === 'list'
  ) {
    return execute(services, params)
  }
  const scope = target.runtime === 'host' ? 'host' : `wsl:${accountDistroKey(target.wslDistro)}`
  const root = getAppEnvironment().getPath('userData')
  // Cover both stores, including the desktop-owned Claude/Codex registration for WSL.
  return runKeyedSerializedOperation(operations, scope, () =>
    withFileTransactionLock(join(root, 'api-service-sync'), () => execute(services, params), {
      existingDirectory: true
    })
  )
}
