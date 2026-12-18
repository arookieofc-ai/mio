import {
  OpenCodeProviderReadParams,
  OpenCodeProviderSaveParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { getManagedDataAccountService } from '../../../../managed-data-accounts/service'
import { agentModelCatalogStore } from '../../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import { defineMethod } from '../../core'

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
      agentModelCatalogStore.expireAgent('opencode')
      agentModelCatalogStore.expireAgent('opencode2')
      return state
    }
  })
]
