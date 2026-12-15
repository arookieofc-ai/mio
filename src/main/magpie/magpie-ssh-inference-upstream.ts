import {
  request as httpRequest,
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse
} from 'node:http'
import { Transform, type TransformCallback } from 'node:stream'
import { RESPONSES_PATH } from './magpie-ssh-inference-request'

const MAX_RESPONSE_BYTES = 128 * 1024 * 1024
const MAX_HEADER_VALUE_BYTES = 4096
const UPSTREAM_HEADERS_TIMEOUT_MS = 5 * 60_000
const MAGPIE_CODEX_KEY = 'magpie-codex'
const SAFE_RESPONSE_HEADERS = [
  'content-type',
  'cache-control',
  'retry-after',
  'request-id',
  'x-request-id'
] as const

function safeResponseHeaders(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const result: OutgoingHttpHeaders = {}
  for (const name of SAFE_RESPONSE_HEADERS) {
    const value = headers[name]
    if (typeof value === 'string' && value.length > 0 && value.length <= MAX_HEADER_VALUE_BYTES) {
      result[name] = value
    }
  }
  return result
}

export function errorType(status: number): string {
  if (status === 401) {
    return 'authentication_error'
  }
  if (status === 403) {
    return 'permission_error'
  }
  if (status === 429) {
    return 'rate_limit_error'
  }
  if (status >= 500) {
    return 'server_error'
  }
  return 'invalid_request_error'
}

export function writeJsonError(
  res: ServerResponse,
  status: number,
  message: string,
  type = errorType(status),
  headers: OutgoingHttpHeaders = {}
): void {
  if (res.headersSent || res.destroyed) {
    res.destroy()
    return
  }
  const body = JSON.stringify({ error: { message, type, param: null, code: null } })
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    connection: 'close',
    ...headers
  })
  res.end(body)
}

export function forwardToMagpie(
  res: ServerResponse,
  setUpstreamAbort: (abort: (() => void) | null) => void,
  upstreamPort: number,
  payload: Buffer,
  metadata: Record<string, string>
): Promise<void> {
  return new Promise((resolve) => {
    let finished = false
    let upstreamRes: IncomingMessage | null = null
    let upstreamReq: ClientRequest | null = null
    let headersTimer: NodeJS.Timeout | undefined
    const finish = (): void => {
      if (finished) {
        return
      }
      finished = true
      if (headersTimer !== undefined) {
        clearTimeout(headersTimer)
      }
      setUpstreamAbort(null)
      resolve()
    }
    const cut = (): void => {
      upstreamReq?.destroy()
      upstreamRes?.destroy()
      res.destroy()
      finish()
    }
    if (res.destroyed || res.writableEnded) {
      finish()
      return
    }
    upstreamReq = httpRequest(
      {
        host: '127.0.0.1',
        port: upstreamPort,
        method: 'POST',
        path: RESPONSES_PATH,
        agent: false,
        headers: {
          accept: 'text/event-stream',
          authorization: `Bearer ${MAGPIE_CODEX_KEY}`,
          'content-type': 'application/json',
          'content-length': String(payload.byteLength),
          'user-agent': 'codex_cli_rs',
          ...metadata
        }
      },
      (upstream) => {
        if (finished) {
          upstream.destroy()
          return
        }
        try {
          if (headersTimer !== undefined) {
            clearTimeout(headersTimer)
          }
          upstreamRes = upstream
          if (res.destroyed || res.writableEnded) {
            upstream.destroy()
            finish()
            return
          }
          res.on('error', cut)
          res.writeHead(upstream.statusCode ?? 502, safeResponseHeaders(upstream.headers))
          res.flushHeaders()
          let received = 0
          const limiter = new Transform({
            transform(chunk: Buffer, _encoding, callback: TransformCallback): void {
              received += chunk.length
              if (received > MAX_RESPONSE_BYTES) {
                callback(new Error('Magpie response exceeded the session limit.'))
                return
              }
              callback(null, chunk)
            }
          })
          upstream.on('error', cut)
          upstream.on('aborted', cut)
          limiter.on('error', cut)
          upstream.pipe(limiter).pipe(res)
          res.on('finish', finish)
          res.on('close', () => {
            if (!res.writableFinished) {
              cut()
            }
          })
        } catch {
          cut()
        }
      }
    )
    upstreamReq.on('error', () => {
      if (finished) {
        return
      }
      if (!res.headersSent) {
        writeJsonError(res, 502, 'Magpie is not reachable.', 'server_error')
      } else {
        res.destroy()
      }
      finish()
    })
    setUpstreamAbort(cut)
    headersTimer = setTimeout(() => {
      upstreamReq?.destroy()
      if (!res.headersSent) {
        writeJsonError(res, 504, 'Magpie did not answer in time.', 'server_error')
      } else {
        res.destroy()
      }
      finish()
    }, UPSTREAM_HEADERS_TIMEOUT_MS)
    upstreamReq.end(payload)
  })
}
