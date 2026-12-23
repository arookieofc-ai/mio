import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ManagedDataAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import { ApiProviderDialog, type ApiProviderAccountEdit } from './ApiProviderDialog'

export type OpenCodeProviderEdit = ApiProviderAccountEdit

export function OpenCodeProviderDialog({
  target,
  runtime,
  account,
  onClose,
  onSaved,
  saveDisabled
}: {
  target: RuntimeClientTarget
  runtime: LocalAccountRuntime
  account: OpenCodeProviderEdit | null
  onClose: () => void
  onSaved: (state: ManagedDataAccountsState) => void
  saveDisabled?: boolean
}): React.JSX.Element {
  return (
    <ApiProviderDialog
      provider="opencode"
      target={target}
      runtime={runtime}
      account={account}
      onClose={onClose}
      onSaved={onSaved}
      saveDisabled={saveDisabled}
      save={(settings) =>
        runtime.runtime === 'wsl'
          ? callRuntimeRpc<ManagedDataAccountsState>(
              target,
              'accounts.wslData',
              {
                target: { runtime: 'wsl', wslDistro: requireWslAccountDistro(runtime.wslDistro) },
                request: { action: 'saveOpenCodeProvider', settings }
              },
              { timeoutMs: 60000 }
            )
          : callRuntimeRpc<ManagedDataAccountsState>(
              target,
              'accounts.openCodeProviderSave',
              settings
            )
      }
    />
  )
}
