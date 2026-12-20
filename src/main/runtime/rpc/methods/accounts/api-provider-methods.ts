import {
  ApiProviderGetParams,
  ApiProviderSaveParams,
  MagpieApiProviderImportParams,
  MagpieCodexAccountImportParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { agentModelCatalogStore } from '../../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import { defineMethod } from '../../core'

export const API_PROVIDER_METHODS = [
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
      agentModelCatalogStore.expireAgent(params.provider)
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
