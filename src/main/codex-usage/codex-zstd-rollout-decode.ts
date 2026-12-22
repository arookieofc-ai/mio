import { zstdTranscriptStream } from '../native-chat/transcript-streaming/transcript-zstd-decompression'

/** Deterministic decode failures can be cached as an empty projection; resource errors must retry. */
export function isDeterministicZstdDecodeError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : null
  return (
    typeof code === 'string' &&
    code.startsWith('ZSTD_error_') &&
    code !== 'ZSTD_error_memory_allocation'
  )
}

export { isZstdTranscriptPath, zstdTranscriptStream }
