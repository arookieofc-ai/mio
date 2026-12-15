import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http'
import { gunzip, zstdDecompress, constants as zlibConstants } from 'node:zlib'

const MAX_REQUEST_BYTES = 128 * 1024 * 1024
const MAX_METADATA_BYTES = 4096
const BODY_READ_TIMEOUT_MS = 60_000
const SESSION_HEADERS = ['session_id', 'session-id', 'thread-id'] as const
const IDENTIFIER_PATTERN = /^[A-Za-z0-9_.:@-]{1,128}$/
const SUBAGENT_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/

export const RESPONSES_PATH = '/v1/responses'

export type BodyEncoding = '' | 'gzip' | 'x-gzip' | 'zstd'

export class InferenceRefusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers: OutgoingHttpHeaders = {}
  ) {
    super(message)
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function authorizeRequest(req: IncomingMessage, expected: string): void {
  const refuse = (): InferenceRefusal =>
    new InferenceRefusal(401, 'A valid session bearer token is required.', {
      'www-authenticate': 'Bearer'
    })
  const header = req.headers.authorization
  if (typeof header !== 'string') {
    throw refuse()
  }
  const match = /^Bearer[ \t]+([A-Za-z0-9_-]+)$/i.exec(header.trim())
  const candidate = match?.[1]
  if (!candidate) {
    throw refuse()
  }
  const candidateBytes = Buffer.from(candidate, 'utf8')
  const expectedBytes = Buffer.from(expected, 'utf8')
  if (
    candidateBytes.byteLength !== expectedBytes.byteLength ||
    !timingSafeEqual(candidateBytes, expectedBytes)
  ) {
    throw refuse()
  }
}

export function assertContentHeaders(req: IncomingMessage): BodyEncoding {
  const contentType = req.headers['content-type']
  if (
    typeof contentType !== 'string' ||
    contentType.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  ) {
    throw new InferenceRefusal(415, 'Content-Type must be application/json.')
  }
  const encoding = (req.headers['content-encoding'] ?? '').trim().toLowerCase()
  if (encoding === '' || encoding === 'identity') {
    return ''
  }
  if (encoding === 'gzip' || encoding === 'x-gzip' || encoding === 'zstd') {
    return encoding
  }
  throw new InferenceRefusal(415, 'Content-Encoding must be identity, gzip or zstd.')
}

export function readBoundedBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const declared = req.headers['content-length']
    if (declared !== undefined) {
      const length = Number(declared)
      if (!Number.isSafeInteger(length) || length < 0) {
        reject(new InferenceRefusal(400, 'Invalid Content-Length.'))
        return
      }
      if (length > MAX_REQUEST_BYTES) {
        req.pause()
        reject(new InferenceRefusal(413, 'The request is too large.'))
        return
      }
    }
    const chunks: Buffer[] = []
    let size = 0
    let settled = false
    let timer: NodeJS.Timeout | undefined
    const settle = (complete: () => void): void => {
      if (settled) {
        return
      }
      settled = true
      if (timer !== undefined) {
        clearTimeout(timer)
      }
      req.removeListener('data', onData)
      complete()
    }
    const onData = (chunk: Buffer): void => {
      size += chunk.length
      if (size > MAX_REQUEST_BYTES) {
        req.pause()
        settle(() => reject(new InferenceRefusal(413, 'The request is too large.')))
        return
      }
      chunks.push(chunk)
    }
    timer = setTimeout(() => {
      req.pause()
      settle(() => reject(new InferenceRefusal(408, 'The request body timed out.')))
    }, BODY_READ_TIMEOUT_MS)
    req.on('data', onData)
    req.on('end', () => settle(() => resolve(Buffer.concat(chunks))))
    req.on('error', () =>
      settle(() => reject(new InferenceRefusal(400, 'The request could not be read.')))
    )
    req.on('close', () => {
      if (!req.complete) {
        settle(() => reject(new InferenceRefusal(400, 'The request was aborted.')))
      }
    })
  })
}

export function decodeBody(body: Buffer, encoding: BodyEncoding): Promise<Buffer> {
  if (encoding === '') {
    return Promise.resolve(body)
  }
  return new Promise((resolve, reject) => {
    const complete = (error: Error | null, decoded: Buffer | null): void => {
      if (error) {
        const code = (error as NodeJS.ErrnoException).code
        reject(
          code === 'ERR_BUFFER_TOO_LARGE'
            ? new InferenceRefusal(413, 'The request is too large.')
            : new InferenceRefusal(400, 'The request body could not be decoded.')
        )
        return
      }
      if (!decoded || decoded.byteLength > MAX_REQUEST_BYTES) {
        reject(new InferenceRefusal(413, 'The request is too large.'))
        return
      }
      resolve(decoded)
    }
    if (encoding === 'zstd') {
      zstdDecompress(
        body,
        {
          maxOutputLength: MAX_REQUEST_BYTES,
          params: { [zlibConstants.ZSTD_d_windowLogMax]: 27 }
        },
        complete
      )
      return
    }
    gunzip(body, { maxOutputLength: MAX_REQUEST_BYTES }, complete)
  })
}

export function preparePayload(decoded: Buffer, model: string): Buffer {
  let parsed: unknown
  try {
    parsed = JSON.parse(decoded.toString('utf8'))
  } catch {
    throw new InferenceRefusal(400, 'Request body must be valid JSON.')
  }
  if (!isPlainObject(parsed)) {
    throw new InferenceRefusal(400, 'Request body must be a JSON object.')
  }
  if (parsed.stream !== true) {
    throw new InferenceRefusal(400, 'Only streaming Responses requests are accepted.')
  }
  parsed.model = model
  const payload = Buffer.from(JSON.stringify(parsed), 'utf8')
  if (payload.byteLength > MAX_REQUEST_BYTES) {
    throw new InferenceRefusal(413, 'The request is too large.')
  }
  return payload
}

function isJsonObject(value: string): boolean {
  try {
    const parsed: unknown = JSON.parse(value)
    return isPlainObject(parsed)
  } catch {
    return false
  }
}

export function safeMetadataHeaders(req: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {}
  const subagent = req.headers['x-openai-subagent']
  if (typeof subagent === 'string') {
    const value = subagent.trim()
    if (SUBAGENT_PATTERN.test(value)) {
      headers['x-openai-subagent'] = value
    }
  }
  const parent = req.headers['x-codex-parent-thread-id']
  if (typeof parent === 'string') {
    const value = parent.trim()
    if (IDENTIFIER_PATTERN.test(value)) {
      headers['x-codex-parent-thread-id'] = value
    }
  }
  const metadata = req.headers['x-codex-turn-metadata']
  if (
    typeof metadata === 'string' &&
    metadata.length <= MAX_METADATA_BYTES &&
    /^[\x20-\x7e]+$/.test(metadata) &&
    isJsonObject(metadata)
  ) {
    headers['x-codex-turn-metadata'] = metadata
  }
  for (const name of SESSION_HEADERS) {
    const raw = req.headers[name]
    if (typeof raw === 'string') {
      const value = raw.trim()
      if (IDENTIFIER_PATTERN.test(value)) {
        headers[name] = value
      }
    }
  }
  return headers
}
