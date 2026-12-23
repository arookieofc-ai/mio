import { readFetchResponseJsonWithinLimit } from '../../../shared/network/fetch-response-body'
import {
  ProviderModelId,
  type ProviderModelRequest
} from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import { isRecord } from '../../../shared/validation/is-record'
import { cancelUnreadResponseBody } from '../../lib/unread-response-body'

export async function requestProviderModels(
  { provider, baseUrl, apiKey }: ProviderModelRequest,
  send: (url: string, init: RequestInit) => Promise<Response>
): Promise<string[]> {
  const claude = provider === 'claude'
  const root = baseUrl.replace(/\/+$/, '')
  const url = root + (claude && !root.endsWith('/v1') ? '/v1/models' : '/models')
  try {
    const response = await send(url, {
      headers: claude
        ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
        : { Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(10_000)
    })
    if (!response.ok) {
      await cancelUnreadResponseBody(response)
      throw new Error('Provider rejected the model request.')
    }
    const payload = await readFetchResponseJsonWithinLimit<unknown>(response, 2 * 1024 * 1024)
    if (!isRecord(payload) || !Array.isArray(payload.data)) {
      throw new Error('Invalid provider response.')
    }
    const names = new Set<string>()
    for (const row of payload.data) {
      if (!isRecord(row) || typeof row.id !== 'string' || row.id.includes(apiKey)) {
        continue
      }
      const parsed = ProviderModelId.safeParse(row.id)
      if (parsed.success) {
        names.add(parsed.data)
      }
      if (names.size >= 1024) {
        break
      }
    }
    if (payload.data.length && !names.size) {
      throw new Error('No valid model identifiers.')
    }
    return [...names]
  } catch {
    // Endpoints can echo credentials in error bodies or headers.
    throw new Error('Could not read the provider model list.')
  }
}
