import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { assertMagpieModelName, listMagpieAgents } from './magpie-agents'
import { resolveMagpieGatewayTarget } from './magpie-discovery'
import {
  assertContentHeaders,
  authorizeRequest,
  decodeBody,
  InferenceRefusal,
  preparePayload,
  readBoundedBody,
  RESPONSES_PATH,
  safeMetadataHeaders
} from './magpie-ssh-inference-request'
import { errorType, forwardToMagpie, writeJsonError } from './magpie-ssh-inference-upstream'

const MAX_INFLIGHT = 32
const MAX_HEADER_SIZE = 16 * 1024
const UPGRADE_REFUSAL =
  'HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'

type ActiveRequest = {
  req: IncomingMessage
  res: ServerResponse
  abortUpstream: (() => void) | null
}

type InferenceContext = {
  token: string
  model: string
  upstreamPort: number
  active: Set<ActiveRequest>
  closed: boolean
}

async function resolveCodexModel(explicit: string | undefined): Promise<string> {
  if (explicit !== undefined) {
    return assertMagpieModelName(explicit)
  }
  const agents = await listMagpieAgents()
  const codex = agents.find(
    (agent) =>
      agent.agent.trim().toLowerCase() === 'codex' ||
      agent.displayName.trim().toLowerCase() === 'codex'
  )
  if (!codex?.connected || !codex.model) {
    throw new Error('Magpie Codex is not connected to a model.')
  }
  return assertMagpieModelName(codex.model)
}

async function handleInference(
  req: IncomingMessage,
  res: ServerResponse,
  context: InferenceContext
): Promise<void> {
  if (context.closed) {
    writeJsonError(res, 503, 'This Magpie session has ended.')
    return
  }
  if (context.active.size >= MAX_INFLIGHT) {
    writeJsonError(
      res,
      429,
      'Too many Magpie inference requests are in flight.',
      'rate_limit_error',
      { 'retry-after': '1' }
    )
    return
  }
  const entry: ActiveRequest = { req, res, abortUpstream: null }
  context.active.add(entry)
  req.on('error', () => undefined)
  res.on('error', () => undefined)
  res.on('close', () => {
    if (!res.writableFinished) {
      entry.abortUpstream?.()
    }
  })
  try {
    authorizeRequest(req, context.token)
    if (req.headers.origin !== undefined) {
      throw new InferenceRefusal(403, 'Browser requests are not accepted.')
    }
    if (req.headers.upgrade !== undefined) {
      throw new InferenceRefusal(426, 'Upgrade requests are not accepted.')
    }
    if (req.url !== RESPONSES_PATH) {
      throw new InferenceRefusal(404, 'Not found.')
    }
    if (req.method !== 'POST') {
      throw new InferenceRefusal(405, 'Method not allowed.', { allow: 'POST' })
    }
    const encoding = assertContentHeaders(req)
    const metadata = safeMetadataHeaders(req)
    const body = await readBoundedBody(req)
    const decoded = await decodeBody(body, encoding)
    const payload = preparePayload(decoded, context.model)
    await forwardToMagpie(
      res,
      (abort) => {
        entry.abortUpstream = abort
      },
      context.upstreamPort,
      payload,
      metadata
    )
  } catch (error) {
    if (res.destroyed) {
      return
    }
    if (res.headersSent) {
      res.destroy()
      return
    }
    if (error instanceof InferenceRefusal) {
      writeJsonError(res, error.status, error.message, errorType(error.status), error.headers)
    } else {
      writeJsonError(res, 502, 'Mio could not reach Magpie.', 'server_error')
    }
  } finally {
    context.active.delete(entry)
  }
}

function listeningPort(server: ReturnType<typeof createServer>): number {
  const address = server.address()
  if (
    address === null ||
    typeof address === 'string' ||
    address.address !== '127.0.0.1' ||
    address.port <= 0
  ) {
    throw new Error('Magpie inference did not bind to 127.0.0.1.')
  }
  return address.port
}

export async function openMagpieSshInference(model?: string) {
  const resolvedModel = await resolveCodexModel(model)
  const target = await resolveMagpieGatewayTarget()
  if (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535) {
    throw new Error('Magpie gateway port is invalid.')
  }
  const token = randomBytes(32).toString('base64url')
  const context: InferenceContext = {
    token,
    model: resolvedModel,
    upstreamPort: target.port,
    active: new Set(),
    closed: false
  }
  const sockets = new Set<Socket>()
  const server = createServer({ maxHeaderSize: MAX_HEADER_SIZE }, (req, res) => {
    void handleInference(req, res, context)
  })
  server.requestTimeout = 0
  server.headersTimeout = 10_000
  server.keepAliveTimeout = 5_000
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
    socket.once('close', () => sockets.delete(socket))
  })
  server.on('upgrade', (_req, socket) => {
    socket.end(UPGRADE_REFUSAL)
  })
  const close = (): void => {
    if (context.closed) {
      return
    }
    context.closed = true
    for (const entry of context.active) {
      entry.abortUpstream?.()
      entry.req.destroy()
      entry.res.destroy()
    }
    context.active.clear()
    for (const socket of sockets) {
      socket.destroy()
    }
    sockets.clear()
    server.close()
    server.closeAllConnections()
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => reject(error)
      server.once('error', onError)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', onError)
        resolve()
      })
    })
    const port = listeningPort(server)
    server.unref()
    server.on('error', close)
    return {
      port,
      token,
      model: resolvedModel,
      close,
      selectModel(next: string) {
        context.model = assertMagpieModelName(next)
      }
    }
  } catch (error) {
    if (server.listening) {
      server.close()
    }
    throw error
  }
}
