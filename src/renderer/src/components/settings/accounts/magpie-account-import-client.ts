import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { MagpieAccountImportParams } from '../../../../../shared/rpc-contract/accounts/accounts-params'
import type {
  MagpieAccountImportItem,
  MagpieAccountImportResult
} from '../../../../../shared/rpc-contract/accounts/magpie-account-import'
import type { MagpieApiProviderImportResult } from '../../../../../shared/rpc-contract/accounts/magpie-api-import'

export type ImportStage = 'login' | 'claude' | 'codex'

export type MagpieImportReport = {
  logins: MagpieAccountImportItem[]
  api: MagpieAccountImportItem[]
  unclassified: MagpieAccountImportItem[]
  ignored: number
  failedStages: ImportStage[]
}

export async function importMagpieAccounts(
  owner: RuntimeClientTarget,
  runtime: LocalAccountRuntime,
  isCurrent: () => boolean,
  onStage: (stage: ImportStage) => void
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
  const report: MagpieImportReport = {
    logins: [],
    api: [],
    unclassified: [],
    ignored: 0,
    failedStages: []
  }
  onStage('login')
  try {
    const { items } = await callRuntimeRpc<MagpieAccountImportResult>(
      owner,
      'accounts.magpieAccountImport',
      { target },
      options
    )
    for (const item of items) {
      if (item.status === 'ignored') {
        report.ignored++
      } else if (item.kind === 'plugin-key') {
        report.api.push(item)
      } else if (item.kind === 'login') {
        report.logins.push(item)
      } else {
        report.unclassified.push(item)
      }
    }
  } catch {
    report.failedStages.push('login')
  }

  // Both APIs read the same providers file. A Claude-only provider is not an ignored Codex account.
  const matchedSources = new Set<string>()
  let sourceCount = 0
  for (const provider of ['claude', 'codex'] as const) {
    if (!isCurrent()) {
      return report
    }
    onStage(provider)
    try {
      const result = await callRuntimeRpc<MagpieApiProviderImportResult>(
        owner,
        'accounts.magpieApiProviderImport',
        { provider, target },
        options
      )
      if (result.provider !== provider) {
        throw new Error('Unexpected Magpie provider.')
      }
      sourceCount = Math.max(sourceCount, result.items.length + result.ignored)
      for (const item of result.items) {
        matchedSources.add(item.id.replace(/^(claude|codex):/, ''))
        report.api.push({
          id: item.id,
          label: item.label,
          agent: provider,
          destination: provider,
          status: item.status,
          needsSignIn: false
        })
      }
    } catch {
      report.failedStages.push(provider)
    }
  }
  if (!report.failedStages.some((stage) => stage !== 'login')) {
    report.ignored += Math.max(0, sourceCount - matchedSources.size)
  }
  return report
}
