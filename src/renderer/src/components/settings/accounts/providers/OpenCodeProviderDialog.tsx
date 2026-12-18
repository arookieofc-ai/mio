import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ManagedDataAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import { ApiProviderDialog, type ApiProviderAccountEdit } from './ApiProviderDialog'

export type OpenCodeProviderEdit = ApiProviderAccountEdit

export function OpenCodeProviderDialog({
  target,
  account,
  onClose,
  onSaved,
  saveDisabled
}: {
  target: RuntimeClientTarget
  account: OpenCodeProviderEdit | null
  onClose: () => void
  onSaved: (state: ManagedDataAccountsState) => void
  saveDisabled?: boolean
}): React.JSX.Element {
  return (
    <ApiProviderDialog
      provider="opencode"
      account={account}
      onClose={onClose}
      onSaved={onSaved}
      saveDisabled={saveDisabled}
      save={(settings) =>
        callRuntimeRpc<ManagedDataAccountsState>(target, 'accounts.openCodeProviderSave', settings)
      }
    />
  )
}
