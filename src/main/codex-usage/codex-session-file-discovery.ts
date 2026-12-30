import { join } from 'node:path'
import { access, lstat, realpath, readdir, stat } from 'node:fs/promises'
import { rolloutTwinPath } from '../codex/history/rollouts/codex-rollout-compressed-twin'
import { isCodexSessionRolloutFileName } from '../codex/history/rollouts/codex-session-file-listing'
import {
  getMioManagedCodexHomePath,
  getSystemCodexHomePath
} from '../codex/configuration/homes/codex-home-paths'
import { getCodexAccountHomeSessionDirectories } from '../codex/history/rollouts/codex-account-home-discovery'
import { listGuestCodexAccountHomes } from '../codex-accounts/managed-homes/guest-codex-account-homes'
import { getLegacyCopiedCodexSessionBridgeScanPreference } from '../codex/history/bridges/codex-session-bridge'
import { normalizeFsPath } from '../usage/worktree-attribution/usage-path-comparison'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'

const YIELD_EVERY_DISCOVERY_ENTRIES = 100

export async function canonicalizePath(pathValue: string): Promise<string> {
  try {
    const resolved = await realpath(pathValue)
    return normalizeFsPath(resolved)
  } catch {
    return normalizeFsPath(pathValue)
  }
}

export async function yieldToEventLoop(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve))
}

async function walkJsonlFiles(
  dirPath: string,
  progress: { entriesVisited: number } = { entriesVisited: 0 }
): Promise<string[]> {
  const entries = await readdir(dirPath, { withFileTypes: true }).catch((error: unknown) => {
    if (isDefinitiveAbsence(error)) {
      return []
    }
    throw error
  })
  const files: string[] = []

  for (const entry of entries) {
    progress.entriesVisited += 1
    if (progress.entriesVisited % YIELD_EVERY_DISCOVERY_ENTRIES === 0) {
      await yieldToEventLoop()
    }
    const fullPath = join(dirPath, entry.name)
    if (entry.isDirectory()) {
      appendDiscoveredFiles(files, await walkJsonlFiles(fullPath, progress))
      continue
    }
    if (entry.isFile() && isCodexSessionRolloutFileName(entry.name)) {
      files.push(fullPath)
    }
  }

  return files
}

function appendDiscoveredFiles(target: string[], source: readonly string[]): void {
  // Spreading large directory listings into push() can exceed V8's argument limit.
  for (const filePath of source) {
    target.push(filePath)
  }
}

export function getCodexSessionsDirectory(): string {
  // The primary runtime uses an Mio-owned home regardless of ambient CODEX_HOME.
  return join(getMioManagedCodexHomePath(), 'sessions')
}

async function ownedSessionsDirectory(home: string): Promise<string[]> {
  const sessionsPath = join(home, 'sessions')
  try {
    // Why: a redirected sessions root could make usage scan unrelated, unbounded trees.
    return (await lstat(sessionsPath)).isDirectory() ? [sessionsPath] : []
  } catch {
    return []
  }
}

export async function getCodexSessionDirectories(): Promise<string[]> {
  const guestSessionDirs = (
    await Promise.all(listGuestCodexAccountHomes().map(ownedSessionsDirectory))
  ).flat()
  // Include runtime, system and account homes to avoid undercounting multi-account usage.
  return [
    getCodexSessionsDirectory(),
    join(getSystemCodexHomePath(), 'sessions'),
    ...getCodexAccountHomeSessionDirectories(),
    // Homes a paired desktop's chosen Codex accounts run in on this host.
    ...guestSessionDirs
  ].filter((dirPath, index, allDirPaths) => allDirPaths.indexOf(dirPath) === index)
}

async function hasLegacyCopiedSessionBridgeMarkers(): Promise<boolean> {
  return access(join(getMioManagedCodexHomePath(), '.mio-session-copies')).then(
    () => true,
    () => false
  )
}

export async function listCodexSessionFiles(): Promise<string[]> {
  const files: string[] = []
  for (const dirPath of await getCodexSessionDirectories()) {
    appendDiscoveredFiles(files, await walkJsonlFiles(dirPath))
  }
  return dedupeCodexSessionFileAliases(files, await hasLegacyCopiedSessionBridgeMarkers())
}

async function dedupeCodexSessionFileAliases(
  files: string[],
  hasLegacyBridgeMarkers: boolean
): Promise<string[]> {
  const excludedAliases = new Set<string>()
  if (hasLegacyBridgeMarkers) {
    for (const [index, filePath] of files.entries()) {
      const legacyCopyBridge = await getLegacyCopiedCodexSessionBridgeScanPreference(filePath)
      if ((index + 1) % YIELD_EVERY_DISCOVERY_ENTRIES === 0) {
        await yieldToEventLoop()
      }
      if (!legacyCopyBridge) {
        continue
      }
      if (legacyCopyBridge.sourceSkipBytes !== null) {
        continue
      }
      excludedAliases.add(
        await getPhysicalFileAliasKey(
          legacyCopyBridge.preferManagedCopy ? legacyCopyBridge.sourcePath : filePath
        )
      )
    }
  }

  const uniquePaths = new Set(files)
  const seenAliases = new Set<string>()
  const uniqueFiles: string[] = []
  for (const [index, filePath] of [...uniquePaths].sort().entries()) {
    // Prefer a plain .jsonl over its compressed .jsonl.zst sibling in the same directory.
    if (filePath.endsWith('.jsonl.zst') && uniquePaths.has(rolloutTwinPath(filePath))) {
      continue
    }
    const aliasKey = await getCodexSessionFileAliasKey(filePath)
    if (excludedAliases.has(aliasKey)) {
      continue
    }
    if (seenAliases.has(aliasKey)) {
      continue
    }
    seenAliases.add(aliasKey)
    uniqueFiles.push(filePath)
    if ((index + 1) % YIELD_EVERY_DISCOVERY_ENTRIES === 0) {
      await yieldToEventLoop()
    }
  }
  return uniqueFiles
}

async function getCodexSessionFileAliasKey(filePath: string): Promise<string> {
  return getPhysicalFileAliasKey(filePath)
}

async function getPhysicalFileAliasKey(filePath: string): Promise<string> {
  try {
    // Windows file IDs can exceed the precision of JavaScript numbers.
    const fileStat = await stat(filePath, { bigint: true })
    if (fileStat.ino !== 0n) {
      return `${fileStat.dev}:${fileStat.ino}`
    }
  } catch {}
  return `path:${await canonicalizePath(filePath)}`
}

export async function getLegacySourceSkipBytesByPath(
  files: string[],
  hasLegacyBridgeMarkers?: boolean
): Promise<Map<string, number>> {
  const sourceSkipBytesByPath = new Map<string, number>()
  if (!(hasLegacyBridgeMarkers ?? (await hasLegacyCopiedSessionBridgeMarkers()))) {
    return sourceSkipBytesByPath
  }
  for (const filePath of files) {
    const legacyCopyBridge = await getLegacyCopiedCodexSessionBridgeScanPreference(filePath)
    if (!legacyCopyBridge || legacyCopyBridge.sourceSkipBytes === null) {
      continue
    }
    const existing = sourceSkipBytesByPath.get(legacyCopyBridge.sourcePath) ?? 0
    sourceSkipBytesByPath.set(
      legacyCopyBridge.sourcePath,
      Math.max(existing, legacyCopyBridge.sourceSkipBytes)
    )
  }
  return sourceSkipBytesByPath
}
