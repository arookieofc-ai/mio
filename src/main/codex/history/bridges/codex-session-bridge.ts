import { access, lstat, mkdir, readFile, readlink, rename, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import {
  getMioManagedCodexHomePath,
  getSystemCodexHomePath
} from '../../configuration/homes/codex-home-paths'
import { listCodexSessionRolloutFilesIncrementally } from '../rollouts/codex-session-file-listing'
import { linkCodexSessionFileAsync } from '../rollouts/codex-session-link'
import type { CodexSessionBridgeIncrementalOptions } from '../rollouts/codex-session-file-listing'
import { legacyCopyLocks } from './codex-legacy-session-copy-lock-holder'
import {
  protectLegacySessionCopy,
  settleLegacySessionCopyName,
  swapLegacySessionCopy,
  type LegacySessionCopyReadBudget
} from './codex-legacy-session-copy'
import {
  legacySessionCopyMarkerPath,
  parseLegacyCopiedSessionMarker,
  type LegacyCopiedSessionMarker
} from './codex-legacy-session-copy-marker'

// Legacy copies a background pass may read to check them against their sources.
const LEGACY_COPY_READ_BUDGET_BYTES = 64 * 1024 * 1024

export type LegacyCopiedCodexSessionBridgeScanPreference = {
  sourcePath: string
  preferManagedCopy: boolean
  sourceSkipBytes: number | null
}

export type CodexSessionBridgeSummary = {
  scannedFiles: number
  linkedFiles: number
}

let backgroundSessionBridgeTask: Promise<void> | null = null

export function startSystemCodexSessionBridgeInBackground(
  options: CodexSessionBridgeIncrementalOptions = {},
  sourceCodexHomePath?: string
): Promise<void> {
  if (backgroundSessionBridgeTask) {
    return backgroundSessionBridgeTask
  }
  const task = syncSystemCodexSessionsIntoManagedHomeIncrementally(options, sourceCodexHomePath)
    .catch((error: unknown) => {
      console.warn('[codex-session-bridge] Background session bridge failed:', error)
    })
    .then(() => undefined)
  backgroundSessionBridgeTask = task
  void task.finally(() => {
    if (backgroundSessionBridgeTask === task) {
      backgroundSessionBridgeTask = null
    }
  })
  return task
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export async function syncSystemCodexSessionsIntoManagedHomeIncrementally(
  options: CodexSessionBridgeIncrementalOptions = {},
  sourceCodexHomePath?: string
): Promise<CodexSessionBridgeSummary> {
  const systemSessionsRoot = join(sourceCodexHomePath || getSystemCodexHomePath(), 'sessions')
  if (!(await pathExists(systemSessionsRoot))) {
    return { scannedFiles: 0, linkedFiles: 0 }
  }

  const managedHome = getMioManagedCodexHomePath()
  const managedSessionsRoot = join(managedHome, 'sessions')
  const summary: CodexSessionBridgeSummary = { scannedFiles: 0, linkedFiles: 0 }
  const readBudget: LegacySessionCopyReadBudget = {
    bytes: LEGACY_COPY_READ_BUDGET_BYTES,
    limit: LEGACY_COPY_READ_BUDGET_BYTES
  }
  const hasLegacyCopies = await pathExists(join(managedHome, '.mio-session-copies'))
  try {
    for await (const systemSessionFilePath of listCodexSessionRolloutFilesIncrementally(
      systemSessionsRoot,
      options
    )) {
      summary.scannedFiles += 1
      const relativePath = relative(systemSessionsRoot, systemSessionFilePath)
      const managedSessionFilePath = join(managedSessionsRoot, relativePath)
      let bridged: boolean | 'existing' | 'missing'
      let mayBeMovedAside = hasLegacyCopies
      do {
        bridged = await bridgeSystemCodexSessionFile(
          systemSessionFilePath,
          managedSessionFilePath,
          relativePath,
          mayBeMovedAside
        )
        if (bridged === 'missing') {
          mayBeMovedAside = false
          const restored = await settleLegacySessionCopyName({ managedHome, relativePath }).then(
            () => true,
            (error: unknown) => {
              console.warn(
                '[codex-session-bridge] Could not restore a legacy copy moved aside:',
                error
              )
              return false
            }
          )
          // Left for a later pass rather than linking the source over a copy that may be aside.
          if (!restored) {
            bridged = false
          }
        }
      } while (bridged === 'missing')
      if (bridged === 'existing') {
        if (
          hasLegacyCopies &&
          (await pathExists(legacySessionCopyMarkerPath(managedHome, relativePath)))
        ) {
          // Past the read budget a copy waits for a later pass; only its marker is hidden from older builds.
          await (readBudget.exhausted
            ? protectLegacySessionCopy({ managedHome, relativePath })
            : swapLegacySessionCopy({
                managedHome,
                relativePath,
                expectedSourcePath: systemSessionFilePath,
                readBudget
              }))
        }
      } else if (bridged) {
        summary.linkedFiles += 1
      }
    }
  } finally {
    // The pass's last window lets go now rather than at its timer.
    await legacyCopyLocks.releaseIfIdle()
  }
  return summary
}

async function bridgeSystemCodexSessionFile(
  systemSessionFilePath: string,
  managedSessionFilePath: string,
  relativePath: string,
  mayBeMovedAside = false
): Promise<boolean | 'existing' | 'missing'> {
  if (await pathExists(managedSessionFilePath)) {
    return (
      (await replaceSymlinkSessionBridgeWithHardlink(
        systemSessionFilePath,
        managedSessionFilePath,
        relativePath
      )) || 'existing'
    )
  }
  // A swap may have stopped with the copy moved aside: linking the source here would hide its bytes.
  if (mayBeMovedAside) {
    return 'missing'
  }
  await mkdir(dirname(managedSessionFilePath), { recursive: true })
  return linkSystemCodexSessionFile(systemSessionFilePath, managedSessionFilePath, relativePath)
}

async function linkSystemCodexSessionFile(
  sourcePath: string,
  targetPath: string,
  relativePath: string
): Promise<boolean> {
  const linked =
    (await linkCodexSessionFileAsync(sourcePath, targetPath, { hardlinkOnly: false })) === 'linked'
  if (linked) {
    await clearLegacyCopiedSessionMarker(relativePath)
  }
  return linked
}

async function replaceSymlinkSessionBridgeWithHardlink(
  sourcePath: string,
  targetPath: string,
  relativePath: string
): Promise<boolean> {
  let replacementPath: string | null = null
  try {
    const targetStat = await lstat(targetPath)
    if (!targetStat.isSymbolicLink()) {
      return false
    }
    const linkTarget = await readlink(targetPath)
    const absoluteLinkTarget = isAbsolute(linkTarget)
      ? linkTarget
      : join(dirname(targetPath), linkTarget)
    if (absoluteLinkTarget !== sourcePath) {
      return false
    }

    replacementPath = `${targetPath}.mio-link-${process.pid}-${Date.now()}`
    if (
      (await linkCodexSessionFileAsync(sourcePath, replacementPath, { hardlinkOnly: true })) !==
      'linked'
    ) {
      return false
    }
    await rm(targetPath, { force: true })
    await rename(replacementPath, targetPath)
    await clearLegacyCopiedSessionMarker(relativePath)
    return true
  } catch (error) {
    console.warn(
      '[codex-session-bridge] Failed to replace symlinked Codex session bridge:',
      sourcePath,
      error
    )
    if (replacementPath) {
      await rm(replacementPath, { force: true })
    }
  }
  return false
}

/** Keep resume scans coherent until legacy copies can be replaced with links. */
export async function getLegacyCopiedCodexSessionBridgeScanPreference(
  sessionFilePath: string
): Promise<LegacyCopiedCodexSessionBridgeScanPreference | null> {
  const managedSessionsRoot = join(getMioManagedCodexHomePath(), 'sessions')
  const relativePath = relative(managedSessionsRoot, sessionFilePath)
  if (
    relativePath === '' ||
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    return null
  }
  const marker = await readLegacyCopiedSessionMarker(relativePath)
  if (!marker) {
    return null
  }

  let targetMatchesMarker = false
  let sourceMatchesMarker = false
  try {
    targetMatchesMarker = fileStatsMatchMarker(await lstat(sessionFilePath), marker, 'target')
  } catch {}
  try {
    sourceMatchesMarker = fileStatsMatchMarker(await lstat(marker.sourcePath), marker, 'source')
  } catch {}

  return {
    // Kept markers spell the source with `/./`; skip-byte lookups key on the listed spelling.
    sourcePath: normalize(marker.sourcePath),
    // Legacy copies share a prefix with their source; scan one full log until they become linked.
    preferManagedCopy: !targetMatchesMarker || sourceMatchesMarker,
    sourceSkipBytes: !targetMatchesMarker && !sourceMatchesMarker ? marker.sourceSize : null
  }
}

async function readLegacyCopiedSessionMarker(
  relativePath: string
): Promise<LegacyCopiedSessionMarker | null> {
  try {
    return parseLegacyCopiedSessionMarker(
      await readFile(
        legacySessionCopyMarkerPath(getMioManagedCodexHomePath(), relativePath),
        'utf-8'
      )
    )
  } catch {
    return null
  }
}

function fileStatsMatchMarker(
  stat: { size: number; mtimeMs: number },
  marker: LegacyCopiedSessionMarker,
  kind: 'source' | 'target'
): boolean {
  const expectedSize = kind === 'source' ? marker.sourceSize : marker.targetSize
  const expectedMtimeMs = kind === 'source' ? marker.sourceMtimeMs : marker.targetMtimeMs
  return stat.size === expectedSize && stat.mtimeMs === expectedMtimeMs
}

async function clearLegacyCopiedSessionMarker(relativePath: string): Promise<void> {
  await rm(legacySessionCopyMarkerPath(getMioManagedCodexHomePath(), relativePath), { force: true })
}
