import { apiProtocols, type ApiProtocol } from '../../../shared/rpc-contract/accounts/api-service'
import { readFetchResponseJsonWithinLimit } from '../../../shared/network/fetch-response-body'
import {
  OpenCodeProviderSettings,
  ProviderApiKey,
  ProviderModelId,
  type ProviderModelRequest
} from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { isRecord } from '../../../shared/validation/is-record'
import { cancelUnreadResponseBody } from '../../lib/unread-response-body'

export type DirectApiModelInput = { protocol: ApiProtocol; baseUrl: string; apiKey: string }
export type DirectApiModelProbeInput = DirectApiModelInput & { model: string }

type ProviderRequestSend = (url: string, init: RequestInit) => Promise<Response>

const MODEL_LIMIT = 1024
const MODEL_LIST_MAX_BYTES = 2 * 1024 * 1024
const PROBE_MAX_BYTES = 256 * 1024
const MODEL_LIST_TIMEOUT_MS = 10_000
const PROBE_TIMEOUT_MS = 15_000
const MAX_MODEL_LIST_PAGES = 16
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

function addModelIdentifier(names: Set<string>, value: unknown, apiKey: string): boolean {
  if (typeof value !== 'string' || value.includes(apiKey)) {
    return false
  }
  const parsed = ProviderModelId.safeParse(value)
  if (!parsed.success || parsed.data.includes(apiKey)) {
    return false
  }
  const size = names.size
  names.add(parsed.data)
  return names.size > size
}

export async function requestProviderModels(
  { provider, baseUrl, apiKey }: ProviderModelRequest,
  send: ProviderRequestSend
): Promise<string[]> {
  const protocol = provider === 'claude' ? 'anthropic' : provider === 'codex' ? 'responses' : 'chat'
  return discoverProviderModels({ protocol, baseUrl, apiKey }, send)
}

function parseDirectInput(input: DirectApiModelInput): DirectApiModelInput | null {
  const { protocol, baseUrl, apiKey } = input
  const url = OpenCodeProviderSettings.shape.baseUrl.safeParse(baseUrl)
  if (!apiProtocols.includes(protocol) || !url.success) {
    return null
  }
  const key = ProviderApiKey.safeParse(apiKey)
  return key.success ? { protocol, baseUrl: url.data, apiKey: key.data } : null
}

export function protocolRoot(protocol: ApiProtocol, baseUrl: string): string {
  const root = baseUrl.replace(/\/+$/, '')
  if (protocol === 'anthropic') {
    return root.endsWith('/v1') ? root : `${root}/v1`
  }
  return protocol === 'gemini' && !/\/v\d+(?:alpha|beta)?$/.test(root) ? `${root}/v1beta` : root
}

function protocolHeaders(protocol: ApiProtocol, apiKey: string, json: boolean) {
  const headers: Record<string, string> =
    protocol === 'anthropic'
      ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
      : protocol === 'gemini'
        ? { 'x-goog-api-key': apiKey }
        : { Authorization: `Bearer ${apiKey}` }
  return json ? { ...headers, 'Content-Type': 'application/json' } : headers
}

function requestInit(method: 'GET' | 'POST', headers: Record<string, string>, body?: string) {
  return {
    method,
    headers,
    body,
    redirect: 'error' as const,
    credentials: 'omit' as const,
    cache: 'no-store' as const,
    signal: AbortSignal.timeout(method === 'GET' ? MODEL_LIST_TIMEOUT_MS : PROBE_TIMEOUT_MS)
  }
}

const isRedirectResponse = (response: Response): boolean =>
  response.redirected ||
  response.type === 'opaqueredirect' ||
  REDIRECT_STATUSES.has(response.status)

async function readSafeJson(response: Response, maxBytes: number): Promise<unknown> {
  if (isRedirectResponse(response) || !response.ok) {
    await cancelUnreadResponseBody(response)
    throw new Error('Provider rejected the request.')
  }
  return readFetchResponseJsonWithinLimit<unknown>(response, maxBytes)
}

function modelListPageUrl(protocol: ApiProtocol, root: string, cursor?: string) {
  const base = `${root}/models`
  if (!cursor) {
    return base
  }
  if (protocol === 'anthropic') {
    return `${base}?after_id=${encodeURIComponent(cursor)}`
  }
  return protocol === 'gemini' ? `${base}?pageToken=${encodeURIComponent(cursor)}` : base
}

export async function discoverProviderModels(
  input: DirectApiModelInput,
  send: ProviderRequestSend
): Promise<string[]> {
  try {
    const parsed = parseDirectInput(input)
    if (!parsed) {
      throw new Error('Invalid direct API input.')
    }
    const { protocol, baseUrl, apiKey } = parsed
    const root = protocolRoot(protocol, baseUrl)
    const names = new Set<string>()
    let cursor: string | undefined
    let sawRows = false
    for (let page = 0; page < MAX_MODEL_LIST_PAGES && names.size < MODEL_LIMIT; page += 1) {
      const response = await send(
        modelListPageUrl(protocol, root, cursor),
        requestInit('GET', protocolHeaders(protocol, apiKey, false))
      )
      const payload = await readSafeJson(response, MODEL_LIST_MAX_BYTES)
      if (!isRecord(payload)) {
        throw new Error('Invalid provider response.')
      }
      const rows = protocol === 'gemini' ? payload.models : payload.data
      if (!Array.isArray(rows)) {
        throw new Error('Invalid provider response.')
      }
      if (rows.length) {
        sawRows = true
      }
      for (const row of rows) {
        if (!isRecord(row)) {
          continue
        }
        const raw = protocol === 'gemini' ? row.name : row.id
        if (typeof raw !== 'string' || raw.includes(apiKey)) {
          continue
        }
        const candidate = protocol === 'gemini' ? raw.replace(/^models\//, '') : raw
        addModelIdentifier(names, candidate, apiKey)
        if (names.size >= MODEL_LIMIT) {
          break
        }
      }
      if (names.size >= MODEL_LIMIT) {
        break
      }
      const next =
        protocol === 'anthropic'
          ? payload.has_more === true
            ? payload.last_id
            : undefined
          : protocol === 'gemini'
            ? payload.nextPageToken
            : undefined
      cursor = typeof next === 'string' && next && next !== cursor ? next : undefined
      if (!cursor) {
        break
      }
    }
    if (sawRows && !names.size) {
      throw new Error('No valid model identifiers.')
    }
    return [...names]
  } catch {
    // Endpoints can echo credentials in error bodies or headers.
    throw new Error('Could not read the provider model list.')
  }
}

function probeRequest(protocol: ApiProtocol, root: string, model: string) {
  const messages = [{ role: 'user', content: 'ping' }]
  if (protocol === 'responses') {
    return {
      url: `${root}/responses`,
      body: { model, input: 'ping', max_output_tokens: 16, stream: false }
    }
  }
  if (protocol === 'anthropic') {
    return { url: `${root}/messages`, body: { model, max_tokens: 1, messages, stream: false } }
  }
  if (protocol === 'chat') {
    return {
      url: `${root}/chat/completions`,
      body: { model, max_tokens: 1, messages, stream: false }
    }
  }
  const id = model.replace(/^models\//, '')
  return {
    url: `${root}/models/${encodeURIComponent(id)}:generateContent`,
    body: {
      contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
      generationConfig: { maxOutputTokens: 1 }
    }
  }
}

function validProbeResponse(protocol: ApiProtocol, payload: unknown): boolean {
  if (!isRecord(payload) || payload.error != null) {
    return false
  }
  if (protocol === 'responses') {
    const shaped =
      Array.isArray(payload.output) &&
      (payload.object === 'response' || typeof payload.status === 'string')
    return shaped && payload.status !== 'failed' && payload.status !== 'cancelled'
  }
  if (protocol === 'anthropic') {
    const content = payload.content
    return (
      payload.type === 'message' &&
      (payload.role === undefined || payload.role === 'assistant') &&
      Array.isArray(content) &&
      content.length > 0 &&
      content.every(isRecord)
    )
  }
  if (protocol === 'chat') {
    const choice = Array.isArray(payload.choices) ? payload.choices[0] : undefined
    if (!isRecord(choice) || !isRecord(choice.message)) {
      return false
    }
    const message = choice.message
    return (
      message.role === 'assistant' ||
      typeof message.content === 'string' ||
      Array.isArray(message.content) ||
      message.content === null
    )
  }
  return (
    Array.isArray(payload.candidates) &&
    payload.candidates.length > 0 &&
    payload.candidates.some(
      (candidate) =>
        isRecord(candidate) &&
        ((isRecord(candidate.content) && Array.isArray(candidate.content.parts)) ||
          typeof candidate.finishReason === 'string')
    )
  )
}

export async function testProviderModel(
  input: DirectApiModelProbeInput,
  send: ProviderRequestSend
): Promise<boolean> {
  try {
    const parsed = parseDirectInput(input)
    const model = ProviderModelId.safeParse(input.model)
    if (!parsed || !model.success) {
      return false
    }
    const { protocol, baseUrl, apiKey } = parsed
    const request = probeRequest(protocol, protocolRoot(protocol, baseUrl), model.data)
    const response = await send(
      request.url,
      requestInit('POST', protocolHeaders(protocol, apiKey, true), JSON.stringify(request.body))
    )
    return validProbeResponse(protocol, await readSafeJson(response, PROBE_MAX_BYTES))
  } catch {
    // Never surface endpoint errors or echo credentials.
    return false
  }
}
