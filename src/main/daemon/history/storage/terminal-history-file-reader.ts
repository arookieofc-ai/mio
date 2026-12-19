import { readNodeFileWithinLimit } from '../../../../shared/file-content/node-bounded-file-reader'

// Cold-restore payload reads must yield the main thread while retaining the byte bound.
export async function readTerminalHistoryBufferAsync(
  filePath: string,
  maxBytes: number
): Promise<Buffer> {
  return (await readNodeFileWithinLimit(filePath, maxBytes)).buffer
}

export async function readTerminalHistoryTextAsync(
  filePath: string,
  maxBytes: number
): Promise<string> {
  return (await readTerminalHistoryBufferAsync(filePath, maxBytes)).toString('utf8')
}

// Byte bounds protect local checkpoints; structural pre-scans reject legitimate link-dense history.
export async function readTerminalHistoryJsonAsync<T>(
  filePath: string,
  maxBytes: number
): Promise<T> {
  return JSON.parse(await readTerminalHistoryTextAsync(filePath, maxBytes)) as T
}
