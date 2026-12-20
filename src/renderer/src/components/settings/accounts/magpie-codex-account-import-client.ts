import { toast } from 'sonner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { MagpieCodexAccountImportResult } from '../../../../../shared/rpc-contract/accounts/magpie-codex-import'
import type { Translate } from '@/i18n/use-translate'
import type { CodexAccountActionRunner } from './accounts-pane-types'

export function importMagpieCodexAccounts(
  target: RuntimeClientTarget,
  accountRuntime: LocalAccountRuntime,
  accountRuntimeUnavailable: boolean,
  isCurrentAccountOwner: () => boolean,
  runCodexAccountAction: CodexAccountActionRunner,
  t: Translate
): Promise<void> {
  if (accountRuntimeUnavailable || !isCurrentAccountOwner()) {
    return Promise.resolve()
  }
  return runCodexAccountAction('adding', async () => {
    const importTarget =
      accountRuntime.runtime === 'wsl'
        ? {
            target: {
              runtime: 'wsl' as const,
              wslDistro: requireWslAccountDistro(accountRuntime.wslDistro)
            }
          }
        : { target: { runtime: 'host' as const, wslDistro: null } }
    const result = await callRuntimeRpc<MagpieCodexAccountImportResult>(
      target,
      'accounts.magpieCodexAccountImport',
      importTarget
    )
    if (!isCurrentAccountOwner()) {
      throw new Error('Magpie Codex account import changed before completion')
    }
    if (result.imported > 0) {
      toast.success(
        t('accounts.magpieCodexImport.success', 'Imported {{count}} Magpie Codex accounts.', {
          count: result.imported,
          defaultValue_one: 'Imported {{count}} Magpie Codex account.'
        })
      )
    } else if (result.failed > 0) {
      toast.error(t('accounts.magpieCodexImport.failed', 'Magpie Codex account import failed.'))
    } else {
      toast.info(
        t('accounts.magpieCodexImport.none', 'No new Magpie Codex login accounts were found.')
      )
    }
    return result.state
  })
}
