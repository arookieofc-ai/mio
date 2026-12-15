import {
  createServer,
  request,
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse
} from 'node:http'
import { gzipSync, zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MagpieAgentSummary } from '../../shared/magpie/magpie-types'
import type * as MagpieAgents from './magpie-agents'

const magpie = vi.hoisted((): { port: number; agents: MagpieAgentSummary[] } => ({
  port: 0,
  agents: []
}))

vi.mock('./magpie-discovery', () => ({
  resolveMagpieGatewayTarget: async () => ({
    port: magpie.port,
    baseUrl: `http://127.0.0.1:${magpie.port}`,
    file: null
  })
}))

vi.mock('./magpie-agents', async (importOriginal) => {
  const actual = await importOriginal<typeof MagpieAgents>()
  return {
    ...actual,
    listMagpieAgents: async () => magpie.agents
  }
})

import { openMagpieSshInference } from './magpie-ssh-inference'

type Session = Awaited<ReturnType<typeof openMagpieSshInference>>

type SeenRequest = {
  method: string
  url: string
  headers: IncomingHttpHeaders
  body: Buffer
}

type Upstream = {
  port: number
  seen: SeenRequest[]
  close: () => Promise<void>
}

type Reply = {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
}

type CallOptions = {
  method?: string
  path?: string
  headers?: Record<string, string>
  body?: Buffer | string
}

const cleanups: (() => void | Promise<void>)[] = []

beforeEach(() => {
  magpie.port = 0
  magpie.agents = []
})

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup()
  }
})

function codexAgent(overrides: Partial<MagpieAgentSummary> = {}): MagpieAgentSummary {
  return {
    agent: 'Codex',
    displayName: 'Codex',
    model: 'provider/codex-model',
    effort: 'high',
    configPath: null,
    connected: true,
    ...overrides
  }
}

function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}.`)), 5000)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })
}

async function startUpstream(
  handler: (
    req: IncomingMessage,
    res: ServerResponse,
    body: Buffer,
    seen: SeenRequest[]
  ) => void | Promise<void>
): Promise<Upstream> {
  const seen: SeenRequest[] = []
  const server = createServer((req, res) => {
    req.on('error', () => undefined)
    res.on('error', () => undefined)
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      seen.push({
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body
      })
      Promise.resolve(handler(req, res, body, seen)).catch(() => {
        if (!res.headersSent) {
          res.writeHead(500)
        }
        res.end()
      })
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('Fake upstream did not bind a TCP port.')
  }
  const upstream: Upstream = {
    port: address.port,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
  return upstream
}

function useUpstream(upstream: Upstream): void {
  magpie.port = upstream.port
  cleanups.push(upstream.close)
}

async function openSession(model?: string): Promise<Session> {
  const session = await openMagpieSshInference(model)
  cleanups.push(session.close)
  return session
}

function requestBody(options: CallOptions): Buffer | undefined {
  if (options.body === undefined) {
    return undefined
  }
  return Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body)
}

function call(port: number, options: CallOptions = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const payload = requestBody(options)
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method: options.method ?? 'POST',
        path: options.path ?? '/v1/responses',
        headers: {
          ...(payload === undefined
            ? {}
            : {
                'content-type': 'application/json',
                'content-length': String(payload.byteLength)
              }),
          ...options.headers
        }
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks)
          })
        )
        res.on('error', reject)
      }
    )
    req.on('error', reject)
    req.end(payload)
  })
}

function callStream(
  port: number,
  options: CallOptions
): {
  firstChunk: Promise<Buffer>
  reply: Promise<Reply>
  abort: () => void
} {
  let clientReq: ClientRequest | null = null
  let resolveFirst: (chunk: Buffer) => void = () => undefined
  let rejectFirst: (error: Error) => void = () => undefined
  const firstChunk = new Promise<Buffer>((resolve, reject) => {
    resolveFirst = resolve
    rejectFirst = reject
  })
  const reply = new Promise<Reply>((resolve, reject) => {
    const payload = requestBody(options)
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method: options.method ?? 'POST',
        path: options.path ?? '/v1/responses',
        headers: {
          'content-type': 'application/json',
          'content-length': String(payload?.byteLength ?? 0),
          ...options.headers
        }
      },
      (res) => {
        const chunks: Buffer[] = []
        let first = true
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk)
          if (first) {
            first = false
            resolveFirst(chunk)
          }
        })
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks)
          })
        )
        res.on('aborted', () => reject(new Error('Response stream aborted.')))
        res.on('error', reject)
      }
    )
    clientReq = req
    req.on('error', (error) => {
      rejectFirst(error)
      reject(error)
    })
    req.end(payload)
  })
  return {
    firstChunk,
    reply,
    abort: () => {
      clientReq?.destroy()
    }
  }
}

function authorized(
  session: Session,
  headers: Record<string, string> = {}
): Record<string, string> {
  return { authorization: `Bearer ${session.token}`, ...headers }
}

const SSE_BODY = 'data: {"type":"response.completed"}\n\n'

describe('Magpie SSH inference forwarder', () => {
  it('resolves the connected Codex model by default and honors an explicit model', async () => {
    const upstream = await startUpstream((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(SSE_BODY)
    })
    useUpstream(upstream)
    magpie.agents = [codexAgent()]

    const session = await openSession()
    expect(session.model).toBe('provider/codex-model')
    expect(session.port).toBeGreaterThan(0)
    expect(session.token).toMatch(/^[A-Za-z0-9_-]{43}$/)

    const reply = await call(session.port, {
      headers: authorized(session),
      body: JSON.stringify({ model: 'remote/other', stream: true, input: [] })
    })
    expect(reply.status).toBe(200)
    expect(reply.body.toString()).toBe(SSE_BODY)

    magpie.agents = [codexAgent({ connected: false })]
    await expect(openMagpieSshInference()).rejects.toThrow('not connected')

    magpie.agents = []
    await expect(openMagpieSshInference()).rejects.toThrow('not connected')

    const explicit = await openSession('user/explicit-model')
    expect(explicit.model).toBe('user/explicit-model')
    await expect(openMagpieSshInference('bad;model')).rejects.toThrow('Invalid model name')
  })

  it('requires the session bearer token and refuses routes, methods, browsers and upgrades', async () => {
    const upstream = await startUpstream((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(SSE_BODY)
    })
    useUpstream(upstream)
    magpie.agents = [codexAgent()]
    const session = await openSession()

    const missing = await call(session.port, { body: '{"stream":true}' })
    expect(missing.status).toBe(401)
    expect(missing.headers['www-authenticate']).toBe('Bearer')

    const wrong = await call(session.port, {
      headers: { authorization: 'Bearer wrong-token' },
      body: '{"stream":true}'
    })
    expect(wrong.status).toBe(401)

    const query = await call(session.port, {
      path: `/v1/responses?key=${session.token}`,
      body: '{"stream":true}'
    })
    expect(query.status).toBe(401)

    const get = await call(session.port, {
      method: 'GET',
      headers: authorized(session)
    })
    expect(get.status).toBe(405)
    expect(get.headers.allow).toBe('POST')

    const compact = await call(session.port, {
      path: '/v1/responses/compact',
      headers: authorized(session),
      body: '{"stream":true}'
    })
    expect(compact.status).toBe(404)

    const models = await call(session.port, {
      path: '/v1/models',
      headers: authorized(session),
      body: '{"stream":true}'
    })
    expect(models.status).toBe(404)

    const queryWithToken = await call(session.port, {
      path: '/v1/responses?x=1',
      headers: authorized(session),
      body: '{"stream":true}'
    })
    expect(queryWithToken.status).toBe(404)

    const browser = await call(session.port, {
      headers: authorized(session, { origin: 'https://evil.example' }),
      body: '{"stream":true}'
    })
    expect(browser.status).toBe(403)

    const upgradeStatus = await new Promise<number>((resolve, reject) => {
      const req = request({
        host: '127.0.0.1',
        port: session.port,
        path: '/v1/responses',
        method: 'GET',
        headers: {
          ...authorized(session),
          connection: 'Upgrade',
          upgrade: 'websocket'
        }
      })
      req.on('response', (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      })
      req.on('upgrade', (_res, socket) => {
        socket.destroy()
        reject(new Error('WebSocket upgrade was unexpectedly accepted.'))
      })
      req.on('error', reject)
      req.end()
    })
    expect(upgradeStatus).toBe(426)
    expect(upstream.seen).toHaveLength(0)
  })

  it('forwards only to fixed Magpie responses with sanitized headers, decoded bodies and the chosen model', async () => {
    const upstream = await startUpstream((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(SSE_BODY)
    })
    useUpstream(upstream)
    magpie.agents = [codexAgent({ model: 'chosen/model' })]
    const session = await openSession()

    const payload = {
      model: 'remote/other-model',
      stream: true,
      input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] }],
      tools: [],
      prompt_cache_key: 'turn-1'
    }
    const gzipReply = await call(session.port, {
      headers: authorized(session, {
        'content-encoding': 'gzip',
        cookie: 'session=secret',
        'x-api-key': 'sk-remote-secret',
        'proxy-authorization': 'Basic secret',
        'x-forwarded-for': '203.0.113.5',
        forwarded: 'for=203.0.113.5',
        'x-real-ip': '203.0.113.5',
        'sec-fetch-site': 'cross-site',
        'x-openai-actor-authorization': 'magpie',
        'x-custom': 'not-allowed',
        'user-agent': 'untrusted-agent/1.0',
        'x-openai-subagent': 'thread_title',
        'x-codex-turn-metadata': '{"thread_source":"thread_title"}',
        'x-codex-parent-thread-id': 'parent-1',
        session_id: 'sess-1'
      }),
      body: gzipSync(Buffer.from(JSON.stringify(payload)))
    })
    expect(gzipReply.status).toBe(200)

    const zstdReply = await call(session.port, {
      headers: authorized(session, { 'content-encoding': 'zstd' }),
      body: zstdCompressSync(Buffer.from(JSON.stringify({ ...payload, model: 'remote/zstd' })))
    })
    expect(zstdReply.status).toBe(200)

    expect(upstream.seen).toHaveLength(2)
    const forwarded = upstream.seen[0]
    expect(forwarded?.method).toBe('POST')
    expect(forwarded?.url).toBe('/v1/responses')
    expect(forwarded?.headers.authorization).toBe('Bearer magpie-codex')
    expect(forwarded?.headers.authorization).not.toContain(session.token)
    expect(forwarded?.headers['content-type']).toBe('application/json')
    expect(forwarded?.headers.accept).toBe('text/event-stream')
    expect(forwarded?.headers['user-agent']).toBe('codex_cli_rs')
    expect(forwarded?.headers['content-encoding']).toBeUndefined()
    for (const forbidden of [
      'cookie',
      'x-api-key',
      'proxy-authorization',
      'x-forwarded-for',
      'forwarded',
      'x-real-ip',
      'origin',
      'sec-fetch-site',
      'x-openai-actor-authorization',
      'x-custom'
    ]) {
      expect(forwarded?.headers[forbidden]).toBeUndefined()
    }
    expect(forwarded?.headers['x-openai-subagent']).toBe('thread_title')
    expect(forwarded?.headers['x-codex-turn-metadata']).toBe('{"thread_source":"thread_title"}')
    expect(forwarded?.headers['x-codex-parent-thread-id']).toBe('parent-1')
    expect(forwarded?.headers.session_id).toBe('sess-1')
    expect(JSON.parse(forwarded?.body.toString() ?? '{}')).toEqual({
      ...payload,
      model: 'chosen/model'
    })
    expect(JSON.parse(upstream.seen[1]?.body.toString() ?? '{}')).toEqual({
      ...payload,
      model: 'chosen/model'
    })
    expect(upstream.seen[1]?.headers['content-encoding']).toBeUndefined()
  })

  it('rejects non-streaming, malformed, unsupported-encoding and oversized requests', async () => {
    const upstream = await startUpstream((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(SSE_BODY)
    })
    useUpstream(upstream)
    magpie.agents = [codexAgent()]
    const session = await openSession()

    const nonStream = await call(session.port, {
      headers: authorized(session),
      body: JSON.stringify({ model: 'x', stream: false, input: [] })
    })
    expect(nonStream.status).toBe(400)

    const malformed = await call(session.port, {
      headers: authorized(session),
      body: '{'
    })
    expect(malformed.status).toBe(400)

    const notJson = await call(session.port, {
      headers: authorized(session, { 'content-type': 'text/plain' }),
      body: '{"stream":true}'
    })
    expect(notJson.status).toBe(415)

    const badEncoding = await call(session.port, {
      headers: authorized(session, { 'content-encoding': 'br' }),
      body: '{"stream":true}'
    })
    expect(badEncoding.status).toBe(415)

    const huge = await new Promise<number>((resolve, reject) => {
      const req = request({
        host: '127.0.0.1',
        port: session.port,
        method: 'POST',
        path: '/v1/responses',
        headers: {
          ...authorized(session),
          'content-type': 'application/json',
          'content-length': String(128 * 1024 * 1024 + 1)
        }
      })
      req.on('response', (res) => {
        res.resume()
        res.on('end', () => {
          req.destroy()
          resolve(res.statusCode ?? 0)
        })
      })
      req.on('error', reject)
      req.flushHeaders()
    })
    expect(huge).toBe(413)
    expect(upstream.seen).toHaveLength(0)
  })

  it('streams SSE without buffering and strips unsafe response headers', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const upstream = await startUpstream(async (_req, res) => {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        'retry-after': '2',
        'x-request-id': 'req-1',
        'set-cookie': 'sid=secret; HttpOnly',
        'www-authenticate': 'Bearer realm="internal"',
        'x-internal': 'nope'
      })
      res.write('data: {"type":"response.created"}\n\n')
      await gate
      res.end('data: {"type":"response.completed"}\n\n')
    })
    useUpstream(upstream)
    magpie.agents = [codexAgent()]
    const session = await openSession()

    const stream = callStream(session.port, {
      headers: authorized(session),
      body: JSON.stringify({ model: 'x', stream: true, input: [] })
    })
    const first = await withTimeout(stream.firstChunk, 'first SSE chunk')
    expect(first.toString()).toContain('response.created')
    release()

    const reply = await withTimeout(stream.reply, 'SSE completion')
    expect(reply.status).toBe(200)
    expect(reply.headers['content-type']).toBe('text/event-stream')
    expect(reply.headers['cache-control']).toBe('no-cache')
    expect(reply.headers['retry-after']).toBe('2')
    expect(reply.headers['x-request-id']).toBe('req-1')
    expect(reply.headers['set-cookie']).toBeUndefined()
    expect(reply.headers['www-authenticate']).toBeUndefined()
    expect(reply.headers['x-internal']).toBeUndefined()
    expect(reply.body.toString()).toContain('response.completed')
  })

  it('passes Magpie errors through without unsafe headers', async () => {
    const upstream = await startUpstream((_req, res) => {
      res.writeHead(429, {
        'content-type': 'application/json',
        'retry-after': '5',
        'set-cookie': 'sid=secret'
      })
      res.end('{"error":{"message":"slow down","type":"rate_limit_error"}}')
    })
    useUpstream(upstream)
    magpie.agents = [codexAgent()]
    const session = await openSession()

    const reply = await call(session.port, {
      headers: authorized(session),
      body: JSON.stringify({ model: 'x', stream: true, input: [] })
    })
    expect(reply.status).toBe(429)
    expect(reply.headers['retry-after']).toBe('5')
    expect(reply.headers['set-cookie']).toBeUndefined()
    expect(JSON.parse(reply.body.toString())).toEqual({
      error: { message: 'slow down', type: 'rate_limit_error' }
    })
  })

  it('propagates client cancellation and close to Magpie and stops listening', async () => {
    let closedUpstreams = 0
    const upstream = await startUpstream((req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: {"type":"response.created"}\n\n')
      const markClosed = (): void => {
        closedUpstreams += 1
      }
      res.on('close', markClosed)
      req.on('close', markClosed)
    })
    useUpstream(upstream)
    magpie.agents = [codexAgent()]
    const session = await openSession()

    const firstStream = callStream(session.port, {
      headers: authorized(session),
      body: JSON.stringify({ model: 'x', stream: true, input: [] })
    })
    const firstReply = firstStream.reply.catch((error: unknown) => error)
    await withTimeout(firstStream.firstChunk, 'first cancellation stream chunk')
    firstStream.abort()
    await withTimeout(firstReply, 'client abort')
    await vi.waitFor(() => expect(closedUpstreams).toBeGreaterThan(0), { timeout: 3000 })

    const closedBefore = closedUpstreams
    const secondStream = callStream(session.port, {
      headers: authorized(session),
      body: JSON.stringify({ model: 'x', stream: true, input: [] })
    })
    const secondReply = secondStream.reply.catch((error: unknown) => error)
    await withTimeout(secondStream.firstChunk, 'second cancellation stream chunk')
    session.close()
    session.close()
    await withTimeout(secondReply, 'session close')
    await vi.waitFor(() => expect(closedUpstreams).toBeGreaterThan(closedBefore), {
      timeout: 3000
    })
    await expect(
      call(session.port, {
        headers: authorized(session),
        body: JSON.stringify({ model: 'x', stream: true, input: [] })
      })
    ).rejects.toThrow()
  })
})
