import {
  ApiServiceParams,
  ApiProviderGetParams,
  ApiProviderModelsParams,
  ApiProviderSaveParams,
  MagpieApiProviderImportParams,
  MagpieCodexAccountImportParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { agentModelCatalogStore } from '../../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import { defineMethod } from '../../core'
import { getMainHttpClient } from '../../../../network/http-client'
import { requestWslProviderModels } from '../../../../providers/accounts/managed-api-provider'
import { requestProviderModels } from '../../../../providers/accounts/provider-model-request'

export const API_PROVIDER_METHODS = [
  defineMethod({
    name: 'accounts.apiServices',
    permission: 'accounts-admin',
    params: ApiServiceParams,
    handler: async (params, { runtime }) => {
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
    }
  }),
  defineMethod({
    name: 'accounts.apiProviderModels',
    permission: 'accounts-admin',
    params: ApiProviderModelsParams,
    handler: async ({ target, request }) =>
      target.runtime === 'wsl'
        ? requestWslProviderModels(target.wslDistro, request)
        : requestProviderModels(request, (url, init) => getMainHttpClient().fetch(url, init))
  }),
  defineMethod({
    name: 'accounts.apiProviderGet',
    permission: 'accounts-admin',
    params: ApiProviderGetParams,
    handler: async ({ provider, accountId }, { runtime }) =>
      runtime.getApiProvider(provider, accountId)
  }),
  defineMethod({
    name: 'accounts.apiProviderSave',
    permission: 'accounts-admin',
    params: ApiProviderSaveParams,
    handler: async (params, { runtime }) => {
      const state = await runtime.saveApiProvider(params)
      agentModelCatalogStore.expireAgent(params.provider)
      return state
    }
  }),
  defineMethod({
    name: 'accounts.magpieApiProviderImport',
    permission: 'accounts-admin',
    params: MagpieApiProviderImportParams,
    handler: async (params, { runtime }) => {
      const result = await runtime.importMagpieApiProviders(params)
      if (result.imported) {
        agentModelCatalogStore.expireAgent(params.provider)
      }
      return result
    }
  }),
  defineMethod({
    name: 'accounts.magpieCodexAccountImport',
    permission: 'accounts-admin',
    params: MagpieCodexAccountImportParams,
    handler: async (params, { runtime }) => runtime.importMagpieCodexAccounts(params)
  })
]
