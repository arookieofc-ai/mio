import { lstat, mkdir, readdir, unlink, writeFile } from 'node:fs/promises'
import type { Dirent, Stats } from 'node:fs'
import { dirname, join } from 'node:path'
import { copyPath } from '../../../shared/copy-path'
import { MIO_PI_AGENT_STATUS_EXTENSION_FILE } from './agent-status/agent-status-extension-source'
import { MIO_PI_PREFILL_EXTENSION_FILE } from './prefill-extension-source'
import { MIO_PI_EXTENSION_FILE } from './titlebar-extension-source'
import { isSafeDescendCandidate } from '../../pty/scrollback/overlay-mirror'

const LEGACY_PI_OVERLAY_MANIFEST_FILE = '.mio-pi-overlay-manifest.json'
const LEGACY_OMP_OVERLAY_MIGRATION_MARKER_FILE = '.mio-omp-overlay-migration-complete'
const PI_AGENT_SETTINGS_FILE = 'settings.json'
const SQLITE_DATABASE_EXTENSION = '.db'
const SQLITE_SIDECAR_SUFFIXES = ['-wal', '-shm', '-journal'] as const
const MANAGED_EXTENSION_FILES = new Set([
  MIO_PI_EXTENSION_FILE,
  MIO_PI_PREFILL_EXTENSION_FILE,
  MIO_PI_AGENT_STATUS_EXTENSION_FILE
])

type DeferredSidecar = {
  baseTargetPath: string
  entry: Dirent
  nextSegments: string[]
}

async function getPathStats(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path)
  } catch {
    return undefined
  }
}

function getSqliteSidecarBaseName(name: string): string | undefined {
  for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
    if (!name.endsWith(suffix)) {
      continue
    }
    const baseName = name.slice(0, -suffix.length)
    return baseName.endsWith(SQLITE_DATABASE_EXTENSION) ? baseName : undefined
  }
  return undefined
}

function shouldSkipLegacyOverlayEntry(pathSegments: string[]): boolean {
  const name = pathSegments.at(-1)
  if (!name) {
    return true
  }
  if (pathSegments.length === 1) {
    return (
      name === LEGACY_PI_OVERLAY_MANIFEST_FILE ||
      name === LEGACY_OMP_OVERLAY_MIGRATION_MARKER_FILE ||
      name === PI_AGENT_SETTINGS_FILE
    )
  }
  return (
    pathSegments.length === 2 &&
    pathSegments[0] === 'extensions' &&
    MANAGED_EXTENSION_FILES.has(name)
  )
}

async function copyLegacyFile(
  overlayPath: string,
  targetPath: string,
  copiedFilePaths: Set<string>
): Promise<boolean> {
  if (await getPathStats(targetPath)) {
    return true
  }
  try {
    await mkdir(dirname(targetPath), { recursive: true })
    await copyPath(overlayPath, targetPath, {
      errorOnExist: true,
      force: false,
      preserveTimestamps: true
    })
    copiedFilePaths.add(targetPath)
    return true
  } catch {
    return false
  }
}

async function removeCopiedFiles(paths: string[], copiedFilePaths: Set<string>): Promise<void> {
  for (const path of paths) {
    if (!copiedFilePaths.delete(path)) {
      continue
    }
    try {
      await unlink(path)
    } catch {
      // Best-effort: withholding the marker lets later spawns retry.
    }
  }
}

async function copyDeferredSidecars(
  overlayDir: string,
  sourceAgentDir: string,
  copiedFilePaths: Set<string>,
  deferredSidecars: DeferredSidecar[]
): Promise<boolean> {
  let completed = true
  const copiedSidecarsByBase = new Map<string, string[]>()
  for (const { baseTargetPath, entry, nextSegments } of deferredSidecars) {
    if (!copiedFilePaths.has(baseTargetPath)) {
      continue
    }

    const overlayPath = join(overlayDir, entry.name)
    const targetPath = join(sourceAgentDir, ...nextSegments)
    const stats = await getPathStats(overlayPath)
    if (!stats) {
      await removeCopiedFiles(
        [baseTargetPath, ...(copiedSidecarsByBase.get(baseTargetPath) ?? [])],
        copiedFilePaths
      )
      completed = false
      continue
    }
    if (stats.isSymbolicLink() || !stats.isFile()) {
      continue
    }
    const wasCopied = copiedFilePaths.has(targetPath)
    if (!(await copyLegacyFile(overlayPath, targetPath, copiedFilePaths))) {
      await removeCopiedFiles(
        [baseTargetPath, ...(copiedSidecarsByBase.get(baseTargetPath) ?? [])],
        copiedFilePaths
      )
      completed = false
      continue
    }
    if (!wasCopied && copiedFilePaths.has(targetPath)) {
      copiedSidecarsByBase.set(baseTargetPath, [
        ...(copiedSidecarsByBase.get(baseTargetPath) ?? []),
        targetPath
      ])
    }
  }
  return completed
}

async function copyMissingLegacyOmpOverlayEntries(
  overlayDir: string,
  sourceAgentDir: string,
  pathSegments: string[] = [],
  copiedFilePaths = new Set<string>()
): Promise<boolean> {
  let completed = true
  let entries: Dirent[]
  try {
    entries = await readdir(overlayDir, { withFileTypes: true })
  } catch {
    return false
  }

  const deferredSidecars: DeferredSidecar[] = []
  for (const entry of entries) {
    const nextSegments = [...pathSegments, entry.name]
    if (shouldSkipLegacyOverlayEntry(nextSegments)) {
      continue
    }

    const sidecarBaseName = getSqliteSidecarBaseName(entry.name)
    if (sidecarBaseName) {
      deferredSidecars.push({
        baseTargetPath: join(sourceAgentDir, ...pathSegments, sidecarBaseName),
        entry,
        nextSegments
      })
      continue
    }

    const overlayPath = join(overlayDir, entry.name)
    const targetPath = join(sourceAgentDir, ...nextSegments)
    const stats = await getPathStats(overlayPath)
    if (!stats) {
      completed = false
      continue
    }
    if (stats.isSymbolicLink()) {
      continue
    }
    if (stats.isDirectory()) {
      const targetStats = await getPathStats(targetPath)
      if (targetStats && !isSafeDescendCandidate(targetStats)) {
        continue
      }
      if (!targetStats) {
        try {
          await mkdir(targetPath, { recursive: true })
        } catch {
          completed = false
          continue
        }
      }
      completed =
        (await copyMissingLegacyOmpOverlayEntries(
          overlayPath,
          sourceAgentDir,
          nextSegments,
          copiedFilePaths
        )) && completed
      continue
    }
    if (!stats.isFile()) {
      continue
    }
    completed = (await copyLegacyFile(overlayPath, targetPath, copiedFilePaths)) && completed
  }

  return (
    (await copyDeferredSidecars(overlayDir, sourceAgentDir, copiedFilePaths, deferredSidecars)) &&
    completed
  )
}

export async function migrateLegacyOmpOverlayState(
  sourceAgentDir: string,
  overlayDir: string
): Promise<void> {
  // Rescue auth/session state stranded by legacy OMP overlays.
  const overlayStats = await getPathStats(overlayDir)
  if (!overlayStats || overlayStats.isSymbolicLink() || !overlayStats.isDirectory()) {
    return
  }
  const markerPath = join(overlayDir, LEGACY_OMP_OVERLAY_MIGRATION_MARKER_FILE)
  if (await getPathStats(markerPath)) {
    return
  }
  try {
    await mkdir(sourceAgentDir, { recursive: true })
    // Pre-managed-extension builds may have saved first-login state only in the overlay.
    if (await copyMissingLegacyOmpOverlayEntries(overlayDir, sourceAgentDir)) {
      // Preserve recovery overlays but avoid rescanning completed migrations on every spawn.
      await writeFile(markerPath, 'complete\n')
    }
  } catch (error) {
    console.warn('[pi-titlebar-extension] failed to migrate legacy OMP overlay state:', error)
  }
}
