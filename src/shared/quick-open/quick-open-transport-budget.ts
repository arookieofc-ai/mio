import { jsonStringContentBytes } from '../json-stream/node-bounded-json-stringify'

const NON_LITERAL_JSON_ASCII = /[^\x20-\x21\x23-\x5b\x5d-\x7e]/

/** Byte accounting for the JSON array returned by files.listAll. */
export function serializedQuickOpenPathBytes(path: string): number {
  return (NON_LITERAL_JSON_ASCII.test(path) ? jsonStringContentBytes(path) : path.length) + 2
}

type QuickOpenSearchReply = {
  files: readonly unknown[]
  totalCount: number
  truncated: boolean
}

/** Keep a ranked Quick Open RPC reply below the request-scoped content ceiling. */
export function limitQuickOpenSearchReplyBySerializedBytes<T extends QuickOpenSearchReply>(
  result: T,
  maxBytes: number
): T {
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') <= maxBytes) {
    return result
  }

  for (let length = result.files.length - 1; length >= 0; length -= 1) {
    const bounded = { ...result, files: result.files.slice(0, length), truncated: true } as T
    if (Buffer.byteLength(JSON.stringify(bounded), 'utf8') <= maxBytes) {
      return bounded
    }
  }

  throw new Error('Quick Open search result exceeds the remote transport budget')
}
