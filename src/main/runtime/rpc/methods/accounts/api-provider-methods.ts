import {
  ApiServiceParams,
  ApiProviderGetParams,
  ApiProviderModelsParams,
  ApiProviderSaveParams,
  MagpieApiProviderImportParams,
  MagpieCodexAccountImportParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { agentModelCatalogStore } from '../../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import { accountsAdminMethod } from '../method-by-permission'
import { getMainHttpClient } from '../../../../network/http-client'
import { requestWslProviderModels } from '../../../../providers/accounts/managed-api-provider'
import { requestProviderModels } from '../../../../providers/accounts/provider-model-request'

export const API_PROVIDER_METHODS = [
  accountsAdminMethod('accounts.apiServices', ApiServiceParams, async (params, { runtime }) => {
    const result = await runtime.manageApiServices(params)
    for (const agent of params.request.action === 'apply'
      ? [params.request.agent]
      : (result.restoredAgents ?? [])) {
      agentModelCatalogStore.expireAgent(agent)
      if (agent === 'opencode') {
        agentModelCatalogStore.expireAgent('opencode2')
      }
    }
    return result
  }),
  accountsAdminMethod(
    'accounts.apiProviderModels',
    ApiProviderModelsParams,
    async ({ target, request }) =>
      target.runtime === 'wsl'
        ? requestWslProviderModels(target.wslDistro, request)
        : requestProviderModels(request, (url, init) => getMainHttpClient().fetch(url, init))
  ),
  accountsAdminMethod(
    'accounts.apiProviderGet',
    ApiProviderGetParams,
    async ({ provider, accountId }, { runtime }) => runtime.getApiProvider(provider, accountId)
  ),
  accountsAdminMethod(
    'accounts.apiProviderSave',
    ApiProviderSaveParams,
    async (params, { runtime }) => {
      const state = await runtime.saveApiProvider(params)
      agentModelCatalogStore.expireAgent(params.provider)
      return state
    }
  ),
  accountsAdminMethod(
    'accounts.magpieApiProviderImport',
    MagpieApiProviderImportParams,
    async (params, { runtime }) => {
      const result = await runtime.importMagpieApiProviders(params)
      if (result.imported) {
        agentModelCatalogStore.expireAgent(params.provider)
      }
      return result
    }
  ),
  accountsAdminMethod(
    'accounts.magpieCodexAccountImport',
    MagpieCodexAccountImportParams,
    async (params, { runtime }) => runtime.importMagpieCodexAccounts(params)
  )
]
