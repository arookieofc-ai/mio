import { createHash } from 'node:crypto'
import { readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'

type SymlinkCleanupMarker = {
  realPath: string
  mtimeMs: number
  size: number
  contentsHash: string
}

export const GROK_SYMLINK_CLEANUP_MARKER_SUFFIX = '.mio-cleaned-symlink'

function markerPath(configPath: string): string {
  return `${configPath}${GROK_SYMLINK_CLEANUP_MARKER_SUFFIX}`
}

function hash(contents: string): string {
  return createHash('sha256').update(contents).digest('hex')
}

export async function recordGrokSymlinkCleanup(
  configPath: string,
  contents: string
): Promise<void> {
  const realPath = await realpath(configPath)
  const stats = await stat(realPath)
  const marker: SymlinkCleanupMarker = {
    realPath,
    mtimeMs: stats.mtimeMs,
    size: stats.size,
    contentsHash: hash(contents)
  }
  await writeFile(markerPath(configPath), `${JSON.stringify(marker)}\n`, {
    encoding: 'utf8',
    mode: 0o600
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export async function matchesRecordedGrokSymlinkCleanup(
  configPath: string,
  contents: string
): Promise<boolean> {
  try {
    const marker: unknown = JSON.parse(await readFile(markerPath(configPath), 'utf8'))
    if (!isRecord(marker)) {
      return false
    }
    const realPath = await realpath(configPath)
    const stats = await stat(realPath)
    return (
      marker.realPath === realPath &&
      marker.mtimeMs === stats.mtimeMs &&
      marker.size === stats.size &&
      marker.contentsHash === hash(contents)
    )
  } catch {
    return false
  }
}

export async function clearGrokSymlinkCleanupMarker(configPath: string): Promise<void> {
  await rm(markerPath(configPath), { force: true })
}
