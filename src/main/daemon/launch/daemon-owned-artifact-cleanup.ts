import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, readFile, rename, unlink } from 'node:fs/promises'
import { pathExists } from '../../filesystem/path-exists'

export function getDaemonArtifactHoldClaimPath(filePath: string): string {
  return `${filePath}.hold-${process.pid}-${randomUUID()}`
}

export function daemonPidRecordOwnedBy(
  content: string,
  expectedPid: number,
  expectedLaunchNonce: string | null
): boolean {
  try {
    const parsed: unknown = JSON.parse(content.trim())
    // Accept legacy integer records so stale ownership cannot block exclusive publication.
    if (typeof parsed === 'number') {
      return expectedLaunchNonce === null && parsed === expectedPid
    }
    if (!parsed || typeof parsed !== 'object') {
      return false
    }
    const record = parsed as { pid?: unknown; launchNonce?: unknown }
    if (record.pid !== expectedPid) {
      return false
    }
    return expectedLaunchNonce === null
      ? record.launchNonce === undefined || record.launchNonce === null
      : record.launchNonce === expectedLaunchNonce
  } catch {
    return false
  }
}

/** Awaited variants for launch and stale-kill paths that must not block the main event loop. */
export async function unlinkOwnedDaemonPidFileAsync(
  pidPath: string,
  expectedPid: number,
  expectedLaunchNonce: string | null
): Promise<boolean> {
  return claimAndUnlinkOwnedFileAsync(pidPath, (content) =>
    daemonPidRecordOwnedBy(content, expectedPid, expectedLaunchNonce)
  )
}

export async function unlinkDaemonPidFileWhenAsync(
  pidPath: string,
  matches: (content: string) => boolean
): Promise<boolean> {
  return claimAndUnlinkOwnedFileAsync(pidPath, matches)
}

async function claimAndUnlinkOwnedFileAsync(
  filePath: string,
  ownsContent: (content: string) => boolean
): Promise<boolean> {
  const claimedPath = getDaemonArtifactHoldClaimPath(filePath)
  try {
    // Claim this entry before inspection; later canonical replacements must survive cleanup.
    await rename(filePath, claimedPath)
  } catch {
    return false
  }
  try {
    if (ownsContent(await readFile(claimedPath, 'utf8'))) {
      await unlink(claimedPath)
      return true
    }
  } catch {
    // Preserve ownership evidence when validation fails.
  }

  const restoredOrReplaced = await restoreClaimedDaemonArtifactAsync(claimedPath, filePath)
  if (restoredOrReplaced) {
    try {
      await unlink(claimedPath)
    } catch {
      // A uniquely named unowned claim is safer to leave than overwriting a replacement.
    }
  }
  return false
}

async function restoreClaimedDaemonArtifactAsync(
  claimedPath: string,
  canonicalPath: string
): Promise<boolean> {
  try {
    await copyFile(claimedPath, canonicalPath, constants.COPYFILE_EXCL)
    return true
  } catch (error) {
    // Failed copies may leave partial files; only EEXIST proves a prior canonical replacement.
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'EEXIST' &&
      (await pathExists(canonicalPath))
    )
  }
}
