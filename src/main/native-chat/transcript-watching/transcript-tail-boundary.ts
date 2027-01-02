import { readTranscriptChunk } from '../transcript-filesystem/wsl-transcript-fs-access'
import type { TranscriptFileHandle } from '../transcript-filesystem/wsl-transcript-fs-access'

export const TAIL_CHUNK_BYTES = 64 * 1024

/** Return null after shrink; never expose uninitialized bytes from an empty allocUnsafe read. */
export async function readTranscriptByteAt(
  handle: TranscriptFileHandle,
  filePath: string,
  position: number,
  signal?: AbortSignal
): Promise<number | null> {
  const { bytesRead, buffer } = await readTranscriptChunk(handle, filePath, position, 1, signal)
  signal?.throwIfAborted()
  return bytesRead === 1 ? buffer[0] : null
}

export async function findLastCompleteLineEnd(
  handle: TranscriptFileHandle,
  filePath: string,
  end: number,
  signal?: AbortSignal
): Promise<number> {
  signal?.throwIfAborted()
  const lastByte = await readTranscriptByteAt(handle, filePath, end - 1, signal)
  if (lastByte === null) {
    return 0
  }
  if (lastByte === 0x0a) {
    return end
  }
  let cursor = end
  while (cursor > 0) {
    signal?.throwIfAborted()
    const start = Math.max(0, cursor - TAIL_CHUNK_BYTES)
    const { bytesRead, buffer } = await readTranscriptChunk(
      handle,
      filePath,
      start,
      cursor - start,
      signal
    )
    signal?.throwIfAborted()
    if (bytesRead < buffer.length) {
      // Shrink invalidates boundaries derived from the old offsets.
      return 0
    }
    const newline = buffer.subarray(0, bytesRead).lastIndexOf(0x0a)
    if (newline !== -1) {
      return start + newline + 1
    }
    cursor = start
  }
  return 0
}
