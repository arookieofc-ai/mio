import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { MagpieAccountImportParams } from '../../../../../shared/rpc-contract/accounts/accounts-params'
import type {
  MagpieAccountImportItem,
  MagpieAccountImportResult,
  MagpieSelection
} from '../../../../../shared/rpc-contract/accounts/magpie-account-import'
import type { MagpieApiProviderImportResult } from '../../../../../shared/rpc-contract/accounts/magpie-api-import'

import type { AccountTab } from './account-services'

type ImportStage = 'profiles' | 'claude' | 'codex'
export type ImportRow = MagpieAccountImportItem & { stage: ImportStage }
export type MagpieImportReport = {
  items: ImportRow[]
  failedStages: ImportStage[]
}

export async function importMagpieAccounts(
  owner: RuntimeClientTarget,
  runtime: LocalAccountRuntime,
  category: AccountTab,
  isCurrent: () => boolean,
  selected?: ImportRow[]
): Promise<MagpieImportReport> {
  const target: MagpieAccountImportParams['target'] =
    runtime.runtime === 'wsl'
      ? { runtime: 'wsl', wslDistro: requireWslAccountDistro(runtime.wslDistro) }
      : { runtime: 'host', wslDistro: null }
  const options = {
    timeoutMs: target.runtime === 'wsl' ? 300_000 : 180_000,
    beforeSend: () => {
      if (!isCurrent()) {
        throw new Error('Magpie import target changed.')
      }
    }
  }
  const report: MagpieImportReport = { items: [], failedStages: [] }
  const stages: ImportStage[] = category === 'api' ? ['profiles', 'codex', 'claude'] : ['profiles']
  for (const stage of stages) {
    if (!isCurrent()) {
      break
    }
    const ids = selected?.filter((row) => row.stage === stage).map((row) => row.id)
    if (ids && !ids.length) {
      continue
    }
    const selection: MagpieSelection = ids ? { mode: 'import', ids } : { mode: 'preview' }
    try {
      if (stage === 'profiles') {
        const result = await callRuntimeRpc<MagpieAccountImportResult>(
          owner,
          'accounts.magpieAccountImport',
          { target, review: { category, selection } },
          options
        )
        for (const item of result.items) {
          if (
            item.status !== 'ignored' &&
            (item.kind === 'plugin-key' ? 'api' : 'login') === category
          ) {
            report.items.push({ ...item, stage })
          }
        }
      } else {
        const result = await callRuntimeRpc<MagpieApiProviderImportResult>(
          owner,
          'accounts.magpieApiProviderImport',
          { provider: stage, target, selection },
          options
        )
        if (result.provider !== stage) {
          throw new Error('Unexpected Magpie provider.')
        }
        for (const { id, label, status } of result.items) {
          report.items.push({
            stage,
            id,
            label,
            agent: stage,
            destination: stage,
            status,
            needsSignIn: false
          })
        }
      }
      if (ids?.some((id) => !report.items.some((row) => row.stage === stage && row.id === id))) {
        report.failedStages.push(stage)
      }
    } catch {
      report.failedStages.push(stage)
    }
  }
  return report
}
