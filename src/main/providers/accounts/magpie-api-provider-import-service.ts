import { createHash } from 'node:crypto'
import { accountDistroKey } from '../../../shared/agent-accounts/runtime-selection'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import type {
  MagpieApiProviderImportParams,
  OpenCodeProviderSettings
} from '../../../shared/rpc-contract/accounts/accounts-params'
import type { MagpieApiProviderImportResult } from '../../../shared/rpc-contract/accounts/magpie-api-import'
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

export function accountMatchesTarget(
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
      accountDistroKey(account.wslDistro) === accountDistroKey(target.wslDistro)
    )
  }
  return (account.managedAuthRuntime ?? account.managedHomeRuntime ?? 'host') === 'host'
}

type SavedProvider = OpenCodeProviderSettings & { label: string }

function sameProviderSettings(
  settings: SavedProvider,
  candidate: MagpieApiProviderCandidate
): boolean {
  return (
    settings.label === candidate.label &&
    settings.baseUrl === candidate.baseUrl &&
    settings.models.length === candidate.models.length &&
    settings.models.every((model, index) => model === candidate.models[index])
  )
}

function candidateId(candidate: MagpieApiProviderCandidate): string {
  return `${candidate.provider}:${candidate.sourceId}`
}

const imports = new Map<string, Promise<void>>()

export function importMagpieApiProviders(
  services: RuntimeAccountServices,
  params: MagpieApiProviderImportParams
): Promise<MagpieApiProviderImportResult> {
  const runtime =
    params.target?.runtime === 'wsl' ? `wsl:${accountDistroKey(params.target.wslDistro)}` : 'host'
  // Competing windows must check for duplicates after the previous import has saved its accounts.
  return runKeyedSerializedOperation(imports, `${params.provider}:${runtime}`, () =>
    importProviders(services, params)
  )
}

async function importProviders(
  services: RuntimeAccountServices,
  params: MagpieApiProviderImportParams
): Promise<MagpieApiProviderImportResult> {
  const service = params.provider === 'claude' ? services.claudeAccounts : services.codexAccounts
  const readResult = await readProviders(params)
  const before = await service.listAccounts()
  const savedSources = new Set<string>()
  const legacy: SavedProvider[] = []
  for (const account of before.accounts) {
    if (!account.apiAccount || !accountMatchesTarget(account, params.target)) {
      continue
    }
    if (account.magpieSourceId) {
      savedSources.add(account.magpieSourceId)
      continue
    }
    if (!readResult.candidates.some((candidate) => candidate.label === account.email)) {
      continue
    }
    try {
      legacy.push({ label: account.email, ...(await service.getApiProvider(account.id)) })
    } catch {
      // A damaged existing API account should remain editable and must not block import.
    }
  }

  const items: MagpieApiProviderImportResult['items'] = []
  let imported = 0
  let skipped = 0
  let failed = 0
  for (const candidate of readResult.candidates) {
    const magpieSourceId = createHash('sha256').update(candidateId(candidate)).digest('hex')
    const id = params.selection
      ? createHash('sha256')
          .update(
            JSON.stringify([magpieSourceId, candidate.label, candidate.baseUrl, candidate.models])
          )
          .digest('hex')
      : candidateId(candidate)
    // Older imports have no source ID. One legacy account can match only one source.
    const legacyIndex = savedSources.has(magpieSourceId)
      ? -1
      : legacy.findIndex((settings) => sameProviderSettings(settings, candidate))
    if (legacyIndex >= 0) {
      legacy.splice(legacyIndex, 1)
    }
    if (params.selection?.mode === 'import' && !params.selection.ids.includes(id)) {
      continue
    }
    if (savedSources.has(magpieSourceId) || legacyIndex >= 0) {
      skipped += 1
      items.push({
        id,
        label: candidate.label,
        status: 'skipped',
        reason: 'Already imported'
      })
      continue
    }
    if (params.selection?.mode === 'preview') {
      savedSources.add(magpieSourceId)
      items.push({ id, label: candidate.label, status: 'available' })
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
        params.target,
        { magpieSourceId }
      )
      savedSources.add(magpieSourceId)
      imported += 1
      items.push({
        id,
        label: candidate.label,
        status: 'imported'
      })
    } catch {
      failed += 1
      items.push({
        id,
        label: candidate.label,
        status: 'failed',
        reason: 'Could not save this provider'
      })
    }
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
