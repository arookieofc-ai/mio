import { lstat, open, realpath, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import {
  isWindowsAbsolutePathLike,
  normalizeRuntimePathForComparison
} from '../../shared/file-access/cross-platform-path'
import type { AcpListingSession } from '../acp/discovery/acp-model-discovery-policy'

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Real Copilot workspace.yaml metadata is ~300 bytes; refuse oversized files before buffering/parsing.
const MAX_WORKSPACE_YAML_BYTES = 16 * 1024

type WorkspaceYamlRecord = { id?: unknown; cwd?: unknown }

function isRecord(value: unknown): value is WorkspaceYamlRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseWorkspaceYaml(value: unknown): { id?: string; cwd: string } | null {
  if (!isRecord(value)) {
    return null
  }
  if (typeof value.cwd !== 'string' || value.cwd.length === 0) {
    return null
  }
  if (value.id !== undefined && typeof value.id !== 'string') {
    return null
  }
  return { ...(value.id === undefined ? {} : { id: value.id }), cwd: value.cwd }
}

function stripWindowsExtendedPrefix(targetPath: string): string {
  if (/^\\\\\?\\UNC\\/i.test(targetPath)) {
    return `\\\\${targetPath.slice(8)}`
  }
  return targetPath.replace(/^\\\\\?\\/, '')
}

async function canonicalComparisonPath(targetPath: string): Promise<string> {
  const unprefixed = stripWindowsExtendedPrefix(targetPath)
  const resolved = await realpath(unprefixed).catch(() =>
    isWindowsAbsolutePathLike(unprefixed) ? unprefixed : resolve(unprefixed)
  )
  return normalizeRuntimePathForComparison(stripWindowsExtendedPrefix(resolved))
}

async function readBoundedRegularFile(filePath: string, maxBytes: number): Promise<string | null> {
  // Check lstat before open so FIFOs or symlinks cannot block a libuv threadpool worker.
  const preInfo = await lstat(filePath).catch(() => null)
  if (!preInfo || !preInfo.isFile() || preInfo.size > maxBytes) {
    return null
  }
  let handle
  try {
    handle = await open(filePath, 'r')
    const info = await handle.stat()
    if (!info.isFile() || info.size > maxBytes) {
      return null
    }
    const buffer = Buffer.alloc(maxBytes + 1)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset)
      if (bytesRead === 0) {
        break
      }
      offset += bytesRead
      if (offset > maxBytes) {
        return null
      }
    }
    return buffer.subarray(0, offset).toString('utf8')
  } catch {
    return null
  } finally {
    await handle?.close().catch(() => {})
  }
}

/** Copilot cannot delete sessions over ACP, so a listing session is removed from disk after exit
 *  only when its `workspace.yaml` proves it belongs to the listing's private folder. */
export async function discardCopilotListingSession({
  sessionId,
  cwd,
  accountHomePath
}: AcpListingSession): Promise<void> {
  if (!SESSION_ID.test(sessionId) || !cwd || !accountHomePath) {
    return
  }
  const sessionStateDir = join(accountHomePath, 'session-state')
  const sessionDir = join(sessionStateDir, sessionId)
  const sessionInfo = await lstat(sessionDir).catch(() => null)
  if (!sessionInfo?.isDirectory()) {
    return
  }
  const raw = await readBoundedRegularFile(
    join(sessionDir, 'workspace.yaml'),
    MAX_WORKSPACE_YAML_BYTES
  )
  if (raw === null) {
    return
  }
  let parsed: unknown
  try {
    parsed = parseYaml(raw, { maxAliasCount: 0 })
  } catch {
    return
  }
  const workspace = parseWorkspaceYaml(parsed)
  if (!workspace) {
    return
  }
  if (workspace.id !== undefined && workspace.id.toLowerCase() !== sessionId.toLowerCase()) {
    return
  }
  const [recordedCwd, listingCwd] = await Promise.all([
    canonicalComparisonPath(workspace.cwd),
    canonicalComparisonPath(cwd)
  ])
  if (recordedCwd !== listingCwd) {
    return
  }
  const current = await lstat(sessionDir).catch(() => null)
  if (
    !current?.isDirectory() ||
    current.dev !== sessionInfo.dev ||
    current.ino !== sessionInfo.ino
  ) {
    return
  }
  await rm(sessionDir, { recursive: true, force: true })
  const lockDir = join(sessionStateDir, '.session-operation-locks')
  if ((await lstat(lockDir).catch(() => null))?.isDirectory()) {
    await rm(join(lockDir, `${sessionId}.lock`), { force: true })
  }
}
