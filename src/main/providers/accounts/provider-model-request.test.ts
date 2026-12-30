import type { ApiProtocol } from '../../../shared/rpc-contract/accounts/api-service'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import {
  discoverProviderModels,
  requestProviderModels,
  testProviderModel
} from './provider-model-request'

it('does not forward credentials to redirects or echo secrets in discovered model IDs', async () => {
  const apiKey = 'test-only-key'
  const paths: string[] = []
  const server = createServer((request, response) => {
    paths.push(request.url ?? '')
    if (request.url === '/other/models') {
      response.writeHead(302, { location: '/v1/models' }).end()
    } else if (request.url === '/v1/models' && request.headers['x-api-key'] === apiKey) {
      response.end(
        JSON.stringify({
          data: [{ id: 'example' }, { id: 'example' }, { id: 'invalid model' }, { id: apiKey }]
        })
      )
    } else {
      response.writeHead(401).end(apiKey)
    }
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Expected an HTTP address.')
    }
    const baseUrl = `http://127.0.0.1:${address.port}`
    await expect(
      requestProviderModels({ provider: 'claude', baseUrl, apiKey }, fetch)
    ).resolves.toEqual(['example'])
    await expect(
      requestProviderModels({ provider: 'codex', baseUrl: `${baseUrl}/other`, apiKey }, fetch)
    ).rejects.toThrow('Could not read the provider model list.')
    expect(paths).toEqual(['/v1/models', '/other/models'])
  } finally {
    server.close()
  }
})

type SentRequest = { url: string; init: RequestInit }

type ProbeBody = {
  model?: unknown
  max_tokens?: unknown
  max_output_tokens?: unknown
  stream?: unknown
  generationConfig?: { maxOutputTokens?: unknown }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

function header(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name)
}

function requestRecorder(
  response: (url: string, init: RequestInit) => Response | Promise<Response>
) {
  const requests: SentRequest[] = []
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    requests.push({ url, init })
    return response(url, init)
  }
  return { requests, send }
}

describe('direct API protocol model discovery and probing', () => {
  it('discovers models with each protocol endpoint, auth header and response shape', async () => {
    const apiKey = 'test-only-key'
    const cases: {
      protocol: ApiProtocol
      baseUrl: string
      url: string
      payload: unknown
      models: string[]
    }[] = [
      {
        protocol: 'responses',
        baseUrl: 'https://api.example.test/v1',
        url: 'https://api.example.test/v1/models',
        payload: { data: [{ id: 'gpt-a' }, { id: 'gpt-a' }, { id: 'bad id' }, { id: apiKey }] },
        models: ['gpt-a']
      },
      {
        protocol: 'chat',
        baseUrl: 'https://api.example.test/v1/',
        url: 'https://api.example.test/v1/models',
        payload: { data: [{ id: 'chat-a' }, { id: apiKey }] },
        models: ['chat-a']
      },
      {
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.test',
        url: 'https://api.anthropic.test/v1/models',
        payload: { data: [{ id: 'claude-a' }, { id: apiKey }], has_more: false },
        models: ['claude-a']
      },
      {
        protocol: 'gemini',
        baseUrl: 'https://gemini.example.test',
        url: 'https://gemini.example.test/v1beta/models',
        payload: {
          models: [
            { name: 'models/gemini-a' },
            { name: 'models/gemini-a' },
            { name: 'bad id' },
            { name: `models/${apiKey}` }
          ]
        },
        models: ['gemini-a']
      }
    ]
    for (const entry of cases) {
      const { requests, send } = requestRecorder(() => jsonResponse(entry.payload))
      await expect(
        discoverProviderModels({ protocol: entry.protocol, baseUrl: entry.baseUrl, apiKey }, send)
      ).resolves.toEqual(entry.models)
      expect(requests).toHaveLength(1)
      const [{ url, init }] = requests
      expect(url).toBe(entry.url)
      expect(init.method).toBe('GET')
      expect(init.redirect).toBe('error')
      expect(init.credentials).toBe('omit')
      expect(init.cache).toBe('no-store')
      expect(init.signal).toBeInstanceOf(AbortSignal)
      expect(header(init, 'content-type')).toBeNull()
      if (entry.protocol === 'anthropic') {
        expect(header(init, 'x-api-key')).toBe(apiKey)
        expect(header(init, 'anthropic-version')).toBe('2023-06-01')
        expect(header(init, 'authorization')).toBeNull()
      } else if (entry.protocol === 'gemini') {
        expect(header(init, 'x-goog-api-key')).toBe(apiKey)
        expect(header(init, 'authorization')).toBeNull()
      } else {
        expect(header(init, 'authorization')).toBe(`Bearer ${apiKey}`)
        expect(header(init, 'x-api-key')).toBeNull()
        expect(header(init, 'x-goog-api-key')).toBeNull()
      }
    }
  })

  it('follows bounded pagination with encoded cursors for Anthropic and Gemini', async () => {
    const apiKey = 'test-only-key'
    const anthropicUrls: string[] = []
    const anthropic = await discoverProviderModels(
      { protocol: 'anthropic', baseUrl: 'https://api.anthropic.test/v1', apiKey },
      async (url) => {
        anthropicUrls.push(url)
        return anthropicUrls.length === 1
          ? jsonResponse({ data: [{ id: 'claude-a' }], has_more: true, last_id: 'next cursor' })
          : jsonResponse({ data: [{ id: 'claude-b' }], has_more: false })
      }
    )
    expect(anthropic).toEqual(['claude-a', 'claude-b'])
    expect(anthropicUrls).toEqual([
      'https://api.anthropic.test/v1/models',
      'https://api.anthropic.test/v1/models?after_id=next%20cursor'
    ])

    const geminiUrls: string[] = []
    const gemini = await discoverProviderModels(
      { protocol: 'gemini', baseUrl: 'https://gemini.example.test/v1beta', apiKey },
      async (url) => {
        geminiUrls.push(url)
        return geminiUrls.length === 1
          ? jsonResponse({ models: [{ name: 'models/gemini-a' }], nextPageToken: 'a+b' })
          : jsonResponse({ models: [{ name: 'models/gemini-b' }] })
      }
    )
    expect(gemini).toEqual(['gemini-a', 'gemini-b'])
    expect(geminiUrls).toEqual([
      'https://gemini.example.test/v1beta/models',
      'https://gemini.example.test/v1beta/models?pageToken=a%2Bb'
    ])

    let repeatedCalls = 0
    await expect(
      discoverProviderModels(
        { protocol: 'anthropic', baseUrl: 'https://api.anthropic.test/v1', apiKey },
        async () => {
          repeatedCalls += 1
          return jsonResponse({
            data: [{ id: `claude-${repeatedCalls}` }],
            has_more: true,
            last_id: 'same'
          })
        }
      )
    ).resolves.toEqual(['claude-1', 'claude-2'])
    expect(repeatedCalls).toBe(2)
  })

  it('rejects redirects, invalid inputs and credential echoes without returning secrets', async () => {
    const apiKey = 'test-only-secret'
    const responses: (() => Response)[] = [
      () =>
        new Response(apiKey, { status: 302, headers: { location: 'https://other.example.test/' } }),
      () => new Response(apiKey, { status: 401 }),
      () => jsonResponse({ data: [{ id: apiKey }] })
    ]
    for (const makeResponse of responses) {
      const { requests, send } = requestRecorder(makeResponse)
      let error: unknown
      try {
        await discoverProviderModels(
          { protocol: 'chat', baseUrl: 'https://api.example.test/v1', apiKey },
          send
        )
      } catch (caught) {
        error = caught
      }
      expect(error).toBeInstanceOf(Error)
      if (!(error instanceof Error)) {
        throw error
      }
      expect(error.message).toBe('Could not read the provider model list.')
      expect(error.message).not.toContain(apiKey)
      expect(requests).toHaveLength(1)
      expect(requests[0].init.redirect).toBe('error')
    }

    let called = false
    const rejectSend = async (): Promise<Response> => {
      called = true
      return jsonResponse({ data: [] })
    }
    for (const baseUrl of [
      'http://api.example.test/v1',
      'https://user:pass@api.example.test/v1',
      'https://api.example.test/v1?proxy=x'
    ]) {
      await expect(
        discoverProviderModels({ protocol: 'chat', baseUrl, apiKey }, rejectSend)
      ).rejects.toThrow('Could not read the provider model list.')
    }
    await expect(
      discoverProviderModels(
        { protocol: 'chat', baseUrl: 'https://api.example.test/v1', apiKey: 'bad key' },
        rejectSend
      )
    ).rejects.toThrow('Could not read the provider model list.')
    expect(called).toBe(false)
  })

  it('sends minimal inference requests and validates the matching protocol response', async () => {
    const apiKey = 'test-only-key'
    const model = 'test-model'
    const cases: {
      protocol: ApiProtocol
      baseUrl: string
      url: string
      payload: unknown
    }[] = [
      {
        protocol: 'responses',
        baseUrl: 'https://api.example.test/v1',
        url: 'https://api.example.test/v1/responses',
        payload: { object: 'response', status: 'completed', output: [{ type: 'message' }] }
      },
      {
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.test',
        url: 'https://api.anthropic.test/v1/messages',
        payload: {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'x' }]
        }
      },
      {
        protocol: 'chat',
        baseUrl: 'https://api.example.test/v1',
        url: 'https://api.example.test/v1/chat/completions',
        payload: { choices: [{ message: { role: 'assistant', content: 'x' } }] }
      },
      {
        protocol: 'gemini',
        baseUrl: 'https://gemini.example.test',
        url: 'https://gemini.example.test/v1beta/models/test-model:generateContent',
        payload: { candidates: [{ content: { role: 'model', parts: [{ text: 'x' }] } }] }
      }
    ]
    for (const entry of cases) {
      const { requests, send } = requestRecorder(() => jsonResponse(entry.payload))
      await expect(
        testProviderModel({ protocol: entry.protocol, baseUrl: entry.baseUrl, apiKey, model }, send)
      ).resolves.toBe(true)
      expect(requests).toHaveLength(1)
      const [{ url, init }] = requests
      expect(url).toBe(entry.url)
      expect(init.method).toBe('POST')
      expect(init.redirect).toBe('error')
      expect(init.credentials).toBe('omit')
      expect(init.cache).toBe('no-store')
      expect(init.signal).toBeInstanceOf(AbortSignal)
      expect(header(init, 'content-type')).toBe('application/json')
      const body: ProbeBody = JSON.parse(String(init.body))
      if (entry.protocol === 'gemini') {
        expect(header(init, 'x-goog-api-key')).toBe(apiKey)
        expect(header(init, 'authorization')).toBeNull()
        expect(body.generationConfig?.maxOutputTokens).toBe(1)
      } else {
        expect(body.model).toBe(model)
        expect(body.stream).toBe(false)
        if (entry.protocol === 'anthropic') {
          expect(header(init, 'x-api-key')).toBe(apiKey)
          expect(header(init, 'anthropic-version')).toBe('2023-06-01')
          expect(body.max_tokens).toBe(1)
        } else {
          expect(header(init, 'authorization')).toBe(`Bearer ${apiKey}`)
          if (entry.protocol === 'responses') {
            expect(body.max_output_tokens).toBe(16)
          } else {
            expect(body.max_tokens).toBe(1)
          }
        }
      }
    }
  })

  it('returns false for mismatched responses, redirects and failed probes without echoing secrets', async () => {
    const apiKey = 'test-only-secret'
    const baseInput = {
      protocol: 'chat' as const,
      baseUrl: 'https://api.example.test/v1',
      apiKey,
      model: 'test-model'
    }
    const wrongPayloads: (() => Response)[] = [
      () => jsonResponse({ object: 'response', status: 'completed', output: [] }),
      () => jsonResponse({ type: 'message', content: [{ type: 'text', text: 'x' }] }),
      () => jsonResponse({ candidates: [{ content: { parts: [{ text: 'x' }] } }] }),
      () => jsonResponse({ choices: [] }),
      () => jsonResponse({ error: { message: apiKey } })
    ]
    for (const makeResponse of wrongPayloads) {
      await expect(testProviderModel(baseInput, async () => makeResponse())).resolves.toBe(false)
    }

    const failures: (() => Promise<Response>)[] = [
      async () =>
        new Response(apiKey, { status: 302, headers: { location: 'https://other.example.test/' } }),
      async () => new Response(apiKey, { status: 401 }),
      async () => {
        throw new Error(`network failure ${apiKey}`)
      }
    ]
    for (const fail of failures) {
      await expect(testProviderModel(baseInput, fail)).resolves.toBe(false)
    }

    let called = false
    const rejectSend = async (): Promise<Response> => {
      called = true
      return jsonResponse({ choices: [{ message: { role: 'assistant', content: 'x' } }] })
    }
    await expect(testProviderModel({ ...baseInput, model: 'bad model' }, rejectSend)).resolves.toBe(
      false
    )
    await expect(testProviderModel({ ...baseInput, apiKey: 'bad key' }, rejectSend)).resolves.toBe(
      false
    )
    await expect(
      testProviderModel({ ...baseInput, baseUrl: 'http://api.example.test/v1' }, rejectSend)
    ).resolves.toBe(false)
    expect(called).toBe(false)
  })
})
