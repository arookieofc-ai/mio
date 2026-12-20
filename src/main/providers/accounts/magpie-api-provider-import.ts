import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  OpenCodeProviderLabel,
  OpenCodeProviderSettings,
  ProviderApiKey,
  type ApiProvider
} from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { isRecord } from '../../../shared/validation/is-record'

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

type MagpieDiscoveryOptions = {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  homeDir?: string
  configDir?: string
}

function readEnvValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const direct = env[name]
  if (direct !== undefined) {
    return direct
  }
  const lower = name.toLowerCase()
  return Object.entries(env).find(([key]) => key.toLowerCase() === lower)?.[1]
}

function resolveHomeDir(options: MagpieDiscoveryOptions): string {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  return (
    options.homeDir ??
    (platform === 'win32'
      ? (readEnvValue(env, 'USERPROFILE') ?? readEnvValue(env, 'HOME'))
      : readEnvValue(env, 'HOME')) ??
    homedir()
  )
}

function resolveConfiguredPath(value: string, platform: NodeJS.Platform): string {
  return platform === 'win32' ? path.win32.resolve(value) : path.posix.resolve(value)
}

export function resolveMagpieConfigDir(options: MagpieDiscoveryOptions = {}): string {
  const platform = options.platform ?? process.platform
  if (options.configDir?.trim()) {
    return resolveConfiguredPath(options.configDir.trim(), platform)
  }
  const env = options.env ?? process.env
  const configured = readEnvValue(env, 'MAGPIE_CONFIG_DIR')
  if (configured?.trim()) {
    return resolveConfiguredPath(configured.trim(), platform)
  }
  const home = resolveHomeDir(options)
  if (platform === 'win32') {
    return path.win32.join(home, '.config', 'magpie')
  }
  return path.posix.join(
    readEnvValue(env, 'XDG_CONFIG_HOME')?.trim() || path.posix.join(home, '.config'),
    'magpie'
  )
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function readModels(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const models = [...new Set(value.filter((model): model is string => typeof model === 'string'))]
    .map((model) => model.trim())
    .filter((model) => model.length > 0)
  return models.length > 0 ? models : null
}

function parseProvider(value: unknown): MagpieProviderRecord | null {
  const record = asRecord(value)
  if (!record) {
    return null
  }
  const id = readString(record.id)
  const key = readString(record.key)
  const models = readModels(record.models)
  if (!id || !key || !models) {
    return null
  }
  return {
    id,
    name: readString(record.name) ?? id,
    key,
    responses: readString(record.responses),
    anthropic: readString(record.anthropic),
    baseAPI: readString(record.baseAPI),
    models
  }
}

function candidateFor(
  record: MagpieProviderRecord,
  provider: ApiProvider
): MagpieApiProviderCandidate | null {
  const baseUrl = provider === 'claude' ? record.anthropic : record.responses
  if (!baseUrl || (provider === 'codex' && record.baseAPI !== 'responses' && !record.responses)) {
    return null
  }
  const key = ProviderApiKey.safeParse(record.key)
  const settings = OpenCodeProviderSettings.safeParse({ baseUrl, models: record.models })
  const label = OpenCodeProviderLabel.safeParse(record.name || record.id)
  if (!key.success || !settings.success || !label.success) {
    return null
  }
  return {
    ...record,
    sourceId: record.id,
    provider,
    label: label.data,
    baseUrl: settings.data.baseUrl,
    models: settings.data.models,
    apiKey: key.data
  }
}

export function parseMagpieApiProviders(
  contents: string,
  provider: ApiProvider
): MagpieApiProviderReadResult {
  let parsed: unknown
  try {
    const sanitized = contents.charCodeAt(0) === 0xfeff ? contents.slice(1) : contents
    parsed = JSON.parse(sanitized)
  } catch {
    return { candidates: [], ignored: 1 }
  }
  const records = asRecord(parsed)
  const values = records?.providers
  if (!Array.isArray(values)) {
    return { candidates: [], ignored: 1 }
  }
  const candidates: MagpieApiProviderCandidate[] = []
  let ignored = 0
  const seen = new Set<string>()
  for (const value of values) {
    const record = parseProvider(value)
    const candidate = record ? candidateFor(record, provider) : null
    if (!candidate || seen.has(candidate.sourceId)) {
      ignored += 1
      continue
    }
    seen.add(candidate.sourceId)
    candidates.push(candidate)
  }
  return { candidates, ignored }
}

export async function readMagpieApiProviders(
  provider: ApiProvider,
  options: MagpieDiscoveryOptions = {}
): Promise<MagpieApiProviderReadResult> {
  try {
    const contents = await readFile(
      path.join(resolveMagpieConfigDir(options), 'providers.json'),
      'utf8'
    )
    return parseMagpieApiProviders(contents, provider)
  } catch (error: unknown) {
    const code = isRecord(error) && error.code
    if (code === 'ENOENT') {
      return { candidates: [], ignored: 0 }
    }
    throw new Error('Could not read Magpie providers.')
  }
}
