import { workspaceMethod } from '../../method-by-permission'
import {
  BindableAccounts,
  ValidateAccountBinding
} from '../../../../../../shared/rpc-contract/github/github-account-binding-params'

export const GITHUB_ACCOUNT_BINDING_METHODS = [
  workspaceMethod('github.listBindableAccounts', BindableAccounts, async (params, { runtime }) =>
    runtime.listGitHubBindableAccounts(params.repo, {
      refreshCapability: params.refreshCapability
    })
  ),
  workspaceMethod(
    'github.validateAccountBinding',
    ValidateAccountBinding,
    async (params, { runtime }) =>
      runtime.validateGitHubAccountBinding(params.repo, {
        host: params.host,
        user: params.user
      })
  )
]
