import { createHash } from 'node:crypto'
import path from 'node:path'
import {
  OpenCodeProviderLabel,
  OpenCodeProviderSettings,
  ProviderApiKey,
  type ApiProvider
} from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import type { ApiProtocol } from '../../../shared/rpc-contract/accounts/api-service'
import {
  readMagpieFile,
  resolveMagpieConfigDir,
  type MagpieDiscoveryOptions
} from './magpie-config-source'
import {
  parseProvider,
  parseProviderEntries,
  type MagpieKey,
  type ParsedMagpieProvider
} from './magpie-provider-record'

export { resolveMagpieConfigDir, type MagpieDiscoveryOptions }

export type MagpieService = {
  sourceId: string
  label: string
  endpoints: Partial<Record<ApiProtocol, string>>
  apiKeys: string[]
  keyDetails?: { label?: string; protocol?: ApiProtocol }[]
  models: string[]
}

export type MagpieServicesReadResult = {
  services: MagpieService[]
  ignored: number
}

type MagpieProviderRecord = {
  id: string
  name: string
  key: string
  responses: string | null
  anthropic: string | null
  baseAPI: string | null
  models: string[]
}

export type MagpieApiProviderCandidate = MagpieProviderRecord & {
  sourceId: string
  provider: ApiProvider
  label: string
  baseUrl: string
  apiKey: string
}

export type MagpieApiProviderReadResult = {
  candidates: MagpieApiProviderCandidate[]
  ignored: number
}

function keyFingerprint(key: string): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 10)
}

function sourceIdFor(provider: ParsedMagpieProvider, key: MagpieKey): string {
  if (provider.keys.length === 1) {
    return provider.id
  }
  if (provider.primaryKey !== null) {
    return key.key === provider.primaryKey
      ? provider.id
      : `${provider.id}#${keyFingerprint(key.key)}`
  }
  return `${provider.id}#${keyFingerprint(key.key)}`
}

function labelForKey(provider: ParsedMagpieProvider, key: MagpieKey): string {
  const hasPrimary = provider.primaryKey !== null
  const isPrimary = hasPrimary && key.key === provider.primaryKey
  if (provider.keys.length === 1 || isPrimary) {
    return provider.label
  }
  const suffixSource =
    key.name && !/[{}\p{Cc}]/u.test(key.name) ? key.name : keyFingerprint(key.key)
  const suffix = suffixSource.slice(0, 48)
  const base = provider.label.slice(0, Math.max(1, 120 - suffix.length - 3))
  const candidate = `${base} (${suffix})`
  const label = OpenCodeProviderLabel.safeParse(candidate)
  return label.success ? label.data : provider.label
}

function candidatesForProvider(
  parsed: ParsedMagpieProvider,
  provider: ApiProvider
): MagpieApiProviderCandidate[] {
  const protocol: ApiProtocol = provider === 'claude' ? 'anthropic' : 'responses'
  const baseUrl = parsed.endpoints[protocol]
  if (!baseUrl || parsed.models.length === 0) {
    return []
  }
  const settings = OpenCodeProviderSettings.safeParse({
    baseUrl,
    models: parsed.models
  })
  if (!settings.success) {
    return []
  }
  const candidates: MagpieApiProviderCandidate[] = []
  for (const key of parsed.keys) {
    if (key.protocol && key.protocol !== protocol) {
      continue
    }
    const parsedKey = ProviderApiKey.safeParse(key.key)
    if (!parsedKey.success) {
      continue
    }
    const label = OpenCodeProviderLabel.safeParse(labelForKey(parsed, key))
    if (!label.success) {
      continue
    }
    candidates.push({
      id: parsed.id,
      name: parsed.name,
      key: parsedKey.data,
      responses: parsed.responses,
      anthropic: parsed.anthropic,
      baseAPI: parsed.baseAPI,
      models: settings.data.models,
      sourceId: sourceIdFor(parsed, key),
      provider,
      label: label.data,
      baseUrl: settings.data.baseUrl,
      apiKey: parsedKey.data
    })
  }
  return candidates
}

export function parseMagpieApiProviders(
  contents: string,
  provider: ApiProvider
): MagpieApiProviderReadResult {
  const values = parseProviderEntries(contents)
  if (!values) {
    return { candidates: [], ignored: 1 }
  }
  const candidates: MagpieApiProviderCandidate[] = []
  let ignored = 0
  const seen = new Set<string>()
  for (const value of values) {
    const record = parseProvider(value)
    if (!record || seen.has(record.id)) {
      ignored += 1
      continue
    }
    seen.add(record.id)
    const providerCandidates = candidatesForProvider(record, provider)
    if (providerCandidates.length === 0) {
      ignored += 1
      continue
    }
    candidates.push(...providerCandidates)
  }
  return { candidates, ignored }
}

export function parseMagpieServices(contents: string): MagpieServicesReadResult {
  const values = parseProviderEntries(contents)
  if (!values) {
    return { services: [], ignored: 1 }
  }
  const services: MagpieService[] = []
  let ignored = 0
  const seen = new Set<string>()
  for (const value of values) {
    const record = parseProvider(value)
    if (!record || seen.has(record.id)) {
      ignored += 1
      continue
    }
    seen.add(record.id)
    services.push({
      sourceId: record.id,
      label: record.label,
      endpoints: { ...record.endpoints },
      apiKeys: record.keys.map((key) => key.key),
      ...(record.keys.some((key) => key.name || key.protocol) && {
        keyDetails: record.keys.map(({ name, protocol }) => ({
          label: name ?? undefined,
          protocol
        }))
      }),
      models: [...record.models]
    })
  }
  return { services, ignored }
}

async function readMagpieProvidersFile(options: MagpieDiscoveryOptions): Promise<string | null> {
  return readMagpieFile(path.join(resolveMagpieConfigDir(options), 'providers.json'))
}

export async function readMagpieServices(
  options: MagpieDiscoveryOptions = {}
): Promise<MagpieServicesReadResult> {
  const contents = await readMagpieProvidersFile(options)
  return contents === null ? { services: [], ignored: 0 } : parseMagpieServices(contents)
}

export async function readMagpieApiProviders(
  provider: ApiProvider,
  options: MagpieDiscoveryOptions = {}
): Promise<MagpieApiProviderReadResult> {
  const contents = await readMagpieProvidersFile(options)
  if (contents === null) {
    return { candidates: [], ignored: 0 }
  }
  return parseMagpieApiProviders(contents, provider)
}
