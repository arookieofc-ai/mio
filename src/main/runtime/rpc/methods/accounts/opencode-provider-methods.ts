import {
  isNativeCliAccountProvider,
  type ManagedDataAccountProvider
} from '../../../../../shared/agent-accounts/managed-account-types'
import { manageWslDataAccount } from '../../../../providers/accounts/magpie-wsl-accounts'
import {
  WslDataAccountParams,
  OpenCodeProviderReadParams,
  OpenCodeProviderSaveParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { getManagedDataAccountService } from '../../../../managed-data-accounts/service'
import { agentModelCatalogStore } from '../../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import type { MioRuntimeService } from '../../../mio-runtime'
import { defineMethod } from '../../core'

export function expireAccountModels(
  provider: ManagedDataAccountProvider,
  runtime?: MioRuntimeService
): void {
  if (provider === 'gemini') {
    runtime?.getUsageRateLimits()?.geminiAccountChanged()
  }
  if (provider === 'grok') {
    runtime?.getUsageRateLimits()?.grokAccountChanged()
  }
  if (provider === 'devin' || isNativeCliAccountProvider(provider)) {
    agentModelCatalogStore.expireAgent(provider)
  } else if (provider === 'opencode') {
    expireOpenCodeModels()
  }
}

function expireOpenCodeModels(): void {
  agentModelCatalogStore.expireAgent('opencode')
  agentModelCatalogStore.expireAgent('opencode2')
}

export const OPENCODE_PROVIDER_METHODS = [
  defineMethod({
    name: 'accounts.openCodeProviderGet',
    permission: 'accounts-admin',
    params: OpenCodeProviderReadParams,
    handler: async ({ accountId }) => getManagedDataAccountService().getOpenCodeProvider(accountId)
  }),
  defineMethod({
    name: 'accounts.openCodeProviderSave',
    permission: 'accounts-admin',
    params: OpenCodeProviderSaveParams,
    handler: async (params) => {
      const state = await getManagedDataAccountService().saveOpenCodeProvider(params)
      expireOpenCodeModels()
      return state
    }
  })
]

export const WSL_DATA_ACCOUNT_METHOD = defineMethod({
  name: 'accounts.wslData',
  permission: 'accounts-admin',
  params: WslDataAccountParams,
  handler: async (params) => {
    const result = await manageWslDataAccount(params)
    const request = params.request
    if (request.action === 'saveOpenCodeProvider') {
      expireOpenCodeModels()
    } else if (request.action === 'select' || request.action === 'remove') {
      expireAccountModels(request.provider)
    }
    return result
  }
})
