import { RenameAccountParams } from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { accountsAdminMethod } from '../method-by-permission'

// Separate methods so hosts older than account names answer method_not_found, not a wrong write.
export const ACCOUNT_RENAME_METHODS = [
  accountsAdminMethod('accounts.renameClaude', RenameAccountParams, async (params, { runtime }) =>
    runtime.renameManagedAccount('claude', params.accountId, params.displayName)
  ),
  accountsAdminMethod('accounts.renameCodex', RenameAccountParams, async (params, { runtime }) =>
    runtime.renameManagedAccount('codex', params.accountId, params.displayName)
  )
]
