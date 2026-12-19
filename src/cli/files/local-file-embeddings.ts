import { request } from 'node:http'
import { Readable } from 'node:stream'
import { readFetchResponseJsonWithinLimit } from '../../shared/network/fetch-response-body'

const MODEL = 'bge-m3:latest'
const DIMENSIONS = 1024
const BATCH_SIZE = 32

export class LocalEmbeddingError extends Error {}

function localModelRequest<ResponseBody>(
  operation: 'show' | 'embed',
  signal: AbortSignal,
  input?: string[]
): Promise<ResponseBody> {
  return new Promise<ResponseBody>((resolve, reject) => {
    const call = request(
      {
        host: '127.0.0.1',
        port: 11434,
        path: `/api/${operation}`,
        agent: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal
      },
      (reply) => {
        if (reply.statusCode !== 200) {
          reply.destroy()
          reject(new Error('Local embedding model unavailable'))
          return
        }
        const stream: unknown = Readable.toWeb(reply)
        if (!(stream instanceof ReadableStream)) {
          reply.destroy()
          reject(new Error('Local model response is not readable'))
          return
        }
        const response = new Response(stream)
        resolve(readFetchResponseJsonWithinLimit<ResponseBody>(response, 2 * 1024 * 1024))
      }
    )
    call.on('error', reject)
    call.end(JSON.stringify({ model: MODEL, input }))
  }).catch((cause: unknown) => {
    throw new LocalEmbeddingError('Local embedding request failed', { cause })
  })
}

async function embed(input: string[], signal: AbortSignal): Promise<number[][]> {
  const response = await localModelRequest<{ embeddings: number[][] } | null>(
    'embed',
    signal,
    input
  )
  const embeddings = response?.embeddings
  if (
    !Array.isArray(embeddings) ||
    embeddings.length !== input.length ||
    !embeddings.every(
      (row) => Array.isArray(row) && row.length === DIMENSIONS && row.every(Number.isFinite)
    )
  ) {
    throw new LocalEmbeddingError('Invalid local embeddings')
  }
  for (const row of embeddings) {
    const norm = Math.sqrt(row.reduce((sum, value) => sum + value * value, 0))
    if (!Number.isFinite(norm) || norm === 0) {
      throw new LocalEmbeddingError('Invalid local embedding norm')
    }
    for (let index = 0; index < row.length; index++) {
      row[index] /= norm
    }
  }
  return embeddings
}

export async function createLocalFileScorer(query: string) {
  const signal = AbortSignal.timeout(45_000)
  const info = await localModelRequest<{
    capabilities?: string[]
    remote_model?: string
    remote_host?: string
    details?: { format?: string }
  } | null>('show', AbortSignal.timeout(2_000))
  if (
    !info ||
    info.remote_model ||
    info.remote_host ||
    info.details?.format !== 'gguf' ||
    !Array.isArray(info.capabilities) ||
    !info.capabilities.includes('embedding')
  ) {
    throw new LocalEmbeddingError('Expected a local embedding model')
  }
  const [target] = await embed([query], signal)
  return async function score(texts: string[]): Promise<number[]> {
    const scores: number[] = []
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const rows = await embed(texts.slice(start, start + BATCH_SIZE), signal)
      for (const row of rows) {
        let similarity = 0
        for (let index = 0; index < DIMENSIONS; index++) {
          similarity += row[index] * target[index]
        }
        if (!Number.isFinite(similarity)) {
          throw new LocalEmbeddingError('Invalid local similarity')
        }
        scores.push(similarity)
      }
    }
    return scores
  }
}
