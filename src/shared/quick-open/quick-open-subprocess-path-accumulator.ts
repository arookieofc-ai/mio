import { GrowingByteBuffer } from '@mio/process-host/growing-byte-buffer'
import { isUtf8ByteLengthWithinLimit } from '../text/utf8-byte-limits'

const QUICK_OPEN_LISTING_MAX_PATH_BYTES = 64 * 1024

export type QuickOpenPathAccumulatorResult = 'continue' | 'stopped' | 'path-too-large'

export class QuickOpenSubprocessPathAccumulator {
  private readonly field = new GrowingByteBuffer()

  constructor(
    private readonly delimiter: number,
    private readonly maxPathBytes = QUICK_OPEN_LISTING_MAX_PATH_BYTES
  ) {
    if (!Number.isInteger(delimiter) || delimiter < 0 || delimiter > 0xff) {
      throw new RangeError('Quick Open path delimiter must be one byte')
    }
    if (!Number.isSafeInteger(maxPathBytes) || maxPathBytes < 0) {
      throw new RangeError('Quick Open path limit must be a non-negative safe integer')
    }
  }

  push(
    rawChunk: Buffer | string,
    onPath: (path: string) => boolean
  ): QuickOpenPathAccumulatorResult {
    const chunk =
      typeof rawChunk === 'string' && (this.delimiter >= 128 || !rawChunk.isWellFormed())
        ? Buffer.from(rawChunk, 'utf8')
        : rawChunk
    const separator = String.fromCharCode(this.delimiter)
    let cursor = 0
    while (cursor < chunk.length) {
      const delimiter =
        typeof chunk === 'string'
          ? chunk.indexOf(separator, cursor)
          : chunk.indexOf(this.delimiter, cursor)
      const end = delimiter === -1 ? chunk.length : delimiter
      const segment =
        typeof chunk === 'string' ? chunk.slice(cursor, end) : chunk.subarray(cursor, end)
      const remaining = this.maxPathBytes - this.field.byteLength
      if (
        typeof segment === 'string'
          ? !isUtf8ByteLengthWithinLimit(segment, remaining)
          : segment.byteLength > remaining
      ) {
        this.clear()
        return 'path-too-large'
      }
      if (delimiter !== -1 && this.field.byteLength === 0) {
        if (!onPath(typeof segment === 'string' ? segment : segment.toString('utf8'))) {
          return 'stopped'
        }
      } else {
        this.field.append(typeof segment === 'string' ? Buffer.from(segment, 'utf8') : segment)
        if (delimiter === -1) {
          return 'continue'
        }
        if (!onPath(this.take())) {
          return 'stopped'
        }
      }
      cursor = delimiter + 1
    }
    return 'continue'
  }

  finish(): string | null {
    return this.field.byteLength > 0 ? this.take() : null
  }

  clear(): void {
    this.field.clear()
  }

  private take(): string {
    return this.field.takeString()
  }
}
