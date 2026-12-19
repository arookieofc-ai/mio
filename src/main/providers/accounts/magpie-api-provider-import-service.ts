import { resolveAccountRuntimeSelection } from '../../../shared/agent-accounts/runtime-selection'
import type {
  ApiProvider,
  MagpieApiProviderImportParams,
  OpenCodeProviderSettings
} from '../../../shared/rpc-contract/accounts/accounts-params'
import type { MagpieApiProviderImportResult } from '../../../shared/rpc-contract/accounts/magpie-api-import'
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../shared/agent-accounts/managed-account-types'
import { isRecord } from '../../../shared/validation/is-record'
import { WSL_MAGPIE_API_PROVIDER_HELPER_FILENAME } from '../../../shared/remote-runtime/miod-distribution/remote-bundle-artifacts'
import type { RuntimeAccountServices } from '../../runtime/agent-session/environment/runtime-account-snapshots'
import { runWslGuestNodeHelper } from '../../wsl/execution/wsl-guest-node-helper'
import {
  readMagpieApiProviders,
  type MagpieApiProviderCandidate,
  type MagpieApiProviderReadResult
} from './magpie-api-provider-import'

function isMagpieApiProviderCandidate(value: unknown): value is MagpieApiProviderCandidate {
  if (!isRecord(value)) {
    return false
  }
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.key === 'string' &&
    (value.responses === null || typeof value.responses === 'string') &&
    (value.anthropic === null || typeof value.anthropic === 'string') &&
    (value.baseAPI === null || typeof value.baseAPI === 'string') &&
    Array.isArray(value.models) &&
    value.models.every((model) => typeof model === 'string') &&
    typeof value.sourceId === 'string' &&
    (value.provider === 'claude' || value.provider === 'codex') &&
    typeof value.label === 'string' &&
    typeof value.baseUrl === 'string' &&
    typeof value.apiKey === 'string'
  )
}

function parseWslImportResult(output: string): MagpieApiProviderReadResult {
  const parsed: unknown = JSON.parse(output)
  const ignored = isRecord(parsed) ? parsed.ignored : null
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.candidates) ||
    typeof ignored !== 'number' ||
    !Number.isInteger(ignored) ||
    ignored < 0
  ) {
    throw new Error('Invalid Magpie provider import response.')
  }
  const candidates = parsed.candidates.filter(isMagpieApiProviderCandidate)
  return {
    candidates,
    ignored: ignored + parsed.candidates.length - candidates.length
  }
}

async function readProviders(
  params: MagpieApiProviderImportParams
): Promise<MagpieApiProviderReadResult> {
  if (params.target?.runtime !== 'wsl') {
    return readMagpieApiProviders(params.provider)
  }
  const output = await runWslGuestNodeHelper({
    distro: params.target.wslDistro,
    helperFilename: WSL_MAGPIE_API_PROVIDER_HELPER_FILENAME,
    helperLabel: 'Magpie API import',
    helperArgs: ['read', params.provider, params.target.wslDistro],
    timeoutMs: 30_000
  })
  return parseWslImportResult(output)
}

function accountMatchesTarget(
  account: {
    managedAuthRuntime?: 'host' | 'wsl'
    managedHomeRuntime?: 'host' | 'wsl'
    wslDistro?: string | null
  },
  target: MagpieApiProviderImportParams['target']
): boolean {
  if (target?.runtime === 'wsl') {
    return (
      (account.managedAuthRuntime ?? account.managedHomeRuntime) === 'wsl' &&
      account.wslDistro?.trim().toLowerCase() === target.wslDistro.trim().toLowerCase()
    )
  }
  return (account.managedAuthRuntime ?? account.managedHomeRuntime ?? 'host') === 'host'
}

function selectedAccountId(
  state: ClaudeRateLimitAccountsState | CodexRateLimitAccountsState,
  target: MagpieApiProviderImportParams['target']
): string | null {
  const selection = state.activeAccountIdsByRuntime ?? {
    host: state.activeAccountId,
    wsl: {}
  }
  const resolved = resolveAccountRuntimeSelection(
    selection,
    target ?? { runtime: 'host', wslDistro: null }
  )
  return resolved.kind === 'selected' ? resolved.accountId : null
}

function sameProviderSettings(
  settings: OpenCodeProviderSettings,
  candidate: MagpieApiProviderCandidate
): boolean {
  return (
    settings.baseUrl === candidate.baseUrl &&
    settings.models.length === candidate.models.length &&
    settings.models.every((model, index) => model === candidate.models[index])
  )
}

function candidateId(candidate: MagpieApiProviderCandidate): string {
  return `${candidate.provider}:${candidate.sourceId}`
}

async function restoreSelection(
  services: RuntimeAccountServices,
  provider: ApiProvider,
  accountId: string | null,
  target: MagpieApiProviderImportParams['target']
): Promise<void> {
  const selectionTarget = target ?? { runtime: 'host' as const, wslDistro: null }
  await (provider === 'claude'
    ? services.claudeAccounts.selectAccountForTarget(accountId, selectionTarget)
    : services.codexAccounts.selectAccountForTarget(accountId, selectionTarget))
}

export async function importMagpieApiProviders(
  services: RuntimeAccountServices,
  params: MagpieApiProviderImportParams
): Promise<MagpieApiProviderImportResult> {
  const service = params.provider === 'claude' ? services.claudeAccounts : services.codexAccounts
  const before = await Promise.resolve(service.listAccounts())
  const readResult = await readProviders(params)
  const existing = new Map<string, OpenCodeProviderSettings>()
  for (const account of before.accounts) {
    if (!account.apiAccount || !accountMatchesTarget(account, params.target)) {
      continue
    }
    try {
      existing.set(account.id, await service.getApiProvider(account.id))
    } catch {
      // A damaged existing API account should remain editable and must not block import.
    }
  }

  const previousAccountId = selectedAccountId(before, params.target)
  const items: MagpieApiProviderImportResult['items'] = []
  let imported = 0
  let skipped = 0
  let failed = 0
  try {
    for (const candidate of readResult.candidates) {
      const duplicate = [...existing.values()].some((settings) =>
        sameProviderSettings(settings, candidate)
      )
      if (duplicate) {
        skipped += 1
        items.push({
          id: candidateId(candidate),
          label: candidate.label,
          status: 'skipped',
          reason: 'Already imported'
        })
        continue
      }
      try {
        await service.saveApiProvider(
          {
            label: candidate.label,
            baseUrl: candidate.baseUrl,
            models: candidate.models,
            apiKey: candidate.apiKey
          },
          params.target
        )
        existing.set(candidate.sourceId, {
          baseUrl: candidate.baseUrl,
          models: candidate.models
        })
        imported += 1
        items.push({
          id: candidateId(candidate),
          label: candidate.label,
          status: 'imported'
        })
      } catch {
        failed += 1
        items.push({
          id: candidateId(candidate),
          label: candidate.label,
          status: 'failed',
          reason: 'Could not save this provider'
        })
      }
    }
  } finally {
    await restoreSelection(services, params.provider, previousAccountId, params.target).catch(
      () => undefined
    )
  }

  const summary = {
    imported,
    skipped,
    failed,
    ignored: readResult.ignored,
    items
  }
  return params.provider === 'claude'
    ? { ...summary, provider: 'claude', state: services.claudeAccounts.listAccounts() }
    : { ...summary, provider: 'codex', state: await services.codexAccounts.listAccounts() }
}
