import { join } from 'node:path'
import type { z } from 'zod'
import {
  apiProtocols,
  protocolAgents,
  type ApiServiceAction
} from '../../../shared/rpc-contract/accounts/api-service'
import { NewOpenCodeProvider } from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import type { ManagedDataAccountService } from '../../managed-data-accounts/service'
import {
  manageServices,
  recordServiceBinding,
  serviceConnection,
  type ServiceUpdate
} from './api-service-store'
import { discoverProviderModels, testProviderModel } from './provider-model-request'

export async function runApiServiceAction(
  root: string,
  request: ApiServiceAction,
  profiles: () => ManagedDataAccountService,
  send: (url: string, init: RequestInit) => Promise<Response>
): Promise<ServiceUpdate | { settings: z.infer<typeof NewOpenCodeProvider> }> {
  const directory = join(root, 'api-services')
  if (!('protocol' in request)) {
    return manageServices(directory, request, undefined, async () => {
      if (request.action !== 'remove') {
        return
      }
      const service = profiles()
      for (const provider of ['opencode', 'grok', 'copilot'] as const) {
        const state = await service.listAfterMutations(provider)
        if (state.accounts.some((account) => account.apiServiceId === request.id)) {
          throw new Error('Remove the synced agent configuration first.')
        }
      }
    })
  }
  const { protocol } = request
  const { restricted, ...settings } = await serviceConnection(directory, request)
  const { baseUrl, apiKey } = settings
  if (request.action === 'models') {
    const models = await discoverProviderModels({ protocol, baseUrl, apiKey }, send)
    return { models }
  }
  if (request.action === 'test' || request.action === 'detect') {
    const candidates = request.action === 'test' || restricted ? [protocol] : apiProtocols
    const verified = await Promise.all(
      candidates.map((candidate) =>
        testProviderModel({ protocol: candidate, baseUrl, apiKey, model: request.model }, send)
      )
    )
    return { protocols: candidates.filter((_, index) => verified[index]) }
  }
  const { agent } = request
  if (
    !protocolAgents[protocol].includes(agent) ||
    !NewOpenCodeProvider.safeParse(settings).success
  ) {
    throw new Error('Choose a compatible agent and at least one model.')
  }
  // Claude and Codex profile ownership lives in the desktop store, including for WSL.
  if (agent === 'claude' || agent === 'codex') {
    if (agent === 'claude') {
      settings.baseUrl = baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '')
    }
    return { settings }
  }
  const applied = await recordServiceBinding(directory, request, () =>
    profiles().applyServiceProfile({
      provider: agent,
      serviceId: request.id,
      protocol,
      settings,
      existingOnly: request.existingOnly
    })
  )
  return applied ? { serviceId: request.id } : {}
}
