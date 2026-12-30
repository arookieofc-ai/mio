import { stripByteOrderMark } from '../../../shared/text/byte-order-mark'
import {
  OpenCodeProviderLabel,
  OpenCodeProviderSettings,
  ProviderApiKey
} from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { apiProtocols, type ApiProtocol } from '../../../shared/rpc-contract/accounts/api-service'
import { isRecord } from '../../../shared/validation/is-record'

const MAX_PROVIDER_MODELS = 1024

export type MagpieKey = {
  key: string
  name: string | null
  protocol?: ApiProtocol
}

export type ParsedMagpieProvider = {
  id: string
  name: string
  label: string
  primaryKey: string | null
  keys: MagpieKey[]
  endpoints: Partial<Record<ApiProtocol, string>>
  responses: string | null
  anthropic: string | null
  baseAPI: string | null
  models: string[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function readEndpoint(value: unknown): string | undefined {
  const url = OpenCodeProviderSettings.shape.baseUrl.safeParse(value)
  return url.success ? url.data : undefined
}

function readModels(value: unknown): string[] | null {
  if (value === undefined || value === null) {
    return []
  }
  if (!Array.isArray(value)) {
    return null
  }
  const models: string[] = []
  const seen = new Set<string>()
  for (const model of value) {
    if (typeof model !== 'string') {
      continue
    }
    const trimmed = model.trim()
    if (!trimmed || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    models.push(trimmed)
    if (models.length > MAX_PROVIDER_MODELS) {
      return null
    }
  }
  return models
}

function readKeys(record: Record<string, unknown>): {
  keys: MagpieKey[]
  primaryKey: string | null
} {
  const keys: MagpieKey[] = []
  const seen = new Set<string>()
  let primaryKey: string | null = null
  const addKey = (value: unknown, name: unknown, protocol: unknown): string | null => {
    const key = ProviderApiKey.safeParse(readString(value))
    if (!key.success || seen.has(key.data)) {
      return null
    }
    const restriction = apiProtocols.find((item) => item === protocol)
    if (protocol != null && protocol !== '' && !restriction) {
      return null
    }
    seen.add(key.data)
    const label = OpenCodeProviderLabel.safeParse(name)
    keys.push({
      key: key.data,
      name: label.success && !label.data.includes(key.data) ? label.data : null,
      protocol: restriction
    })
    return key.data
  }
  if (readString(record.key)) {
    primaryKey = addKey(record.key, record.keyName, record.keyProtocol)
  }
  if (Array.isArray(record.keys)) {
    for (const entry of record.keys) {
      if (typeof entry === 'string') {
        addKey(entry, null, null)
        continue
      }
      const keyEntry = asRecord(entry)
      if (keyEntry) {
        addKey(keyEntry.key, keyEntry.name, keyEntry.protocol)
      }
    }
  }
  return { keys, primaryKey }
}

export function parseProvider(value: unknown): ParsedMagpieProvider | null {
  const record = asRecord(value)
  if (!record) {
    return null
  }
  const id = readString(record.id)
  if (!id) {
    return null
  }
  const name = readString(record.name) ?? id
  const label = OpenCodeProviderLabel.safeParse(name)
  if (!label.success) {
    return null
  }
  const models = readModels(record.models)
  if (!models) {
    return null
  }
  const endpoints: Partial<Record<ApiProtocol, string>> = {}
  for (const protocol of apiProtocols) {
    const endpoint = readEndpoint(record[protocol])
    if (endpoint) {
      endpoints[protocol] = endpoint
    }
  }
  const { keys: allKeys, primaryKey } = readKeys(record)
  const keys = allKeys.filter((key) => !key.protocol || endpoints[key.protocol])
  if (keys.length === 0 || Object.keys(endpoints).length === 0) {
    return null
  }
  return {
    id,
    name,
    label: label.data,
    primaryKey,
    keys,
    endpoints,
    responses: readString(record.responses),
    anthropic: readString(record.anthropic),
    baseAPI: readString(record.baseAPI),
    models
  }
}

export function parseProviderEntries(contents: string): unknown[] | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(stripByteOrderMark(contents))
  } catch {
    return null
  }
  const records = asRecord(parsed)
  const values = records?.providers
  return Array.isArray(values) ? values : null
}
