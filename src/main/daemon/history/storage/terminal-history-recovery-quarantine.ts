import { createHash, randomUUID } from 'node:crypto'
import { access, lstat, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  ensurePrivateDirAsync,
  PRIVATE_FILE_MODE
} from '../../endpoint/publication/daemon-private-file-modes'
import { getHistorySessionDirName } from './history-paths'

const QUARANTINE_DIR_NAME = '.recovery-quarantine'
const RECOVERY_PROTECTION_MARKER = '.unreadable-recovery'

export type TerminalHistoryDirectoryFingerprint = string | null

export type HistoryRecoveryFreeze = {
  readonly sessionId: string
  readonly token: string
}

export type ActiveHistoryRecoveryFreeze = {
  handle: HistoryRecoveryFreeze
  fingerprint?: TerminalHistoryDirectoryFingerprint
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath)
    return true
  } catch {
    return false
  }
}

export function isTerminalHistoryQuarantineEntry(name: string): boolean {
  return name === QUARANTINE_DIR_NAME
}

export function getTerminalHistoryQuarantineOwnerDir(basePath: string, sessionId: string): string {
  const sessionHash = createHash('sha256').update(sessionId).digest('hex')
  return join(basePath, QUARANTINE_DIR_NAME, sessionHash)
}

// Reference-count across managers so permission sweeps cannot change frozen recovery fingerprints.
const recoveryFrozenSessionDirs = new Map<string, number>()

export function markTerminalHistorySessionRecoveryFrozen(sessionDir: string): void {
  const key = resolve(sessionDir)
  recoveryFrozenSessionDirs.set(key, (recoveryFrozenSessionDirs.get(key) ?? 0) + 1)
}

export function unmarkTerminalHistorySessionRecoveryFrozen(sessionDir: string): void {
  const key = resolve(sessionDir)
  const held = recoveryFrozenSessionDirs.get(key)
  if (held === undefined) {
    return
  }
  if (held > 1) {
    recoveryFrozenSessionDirs.set(key, held - 1)
  } else {
    recoveryFrozenSessionDirs.delete(key)
  }
}

/** Protect frozen or quarantined session trees from mutations outside their recovery handshake. */
export async function isTerminalHistorySessionDirRecoveryProtected(
  sessionDir: string
): Promise<boolean> {
  if (recoveryFrozenSessionDirs.has(resolve(sessionDir))) {
    return true
  }
  return pathExists(join(sessionDir, RECOVERY_PROTECTION_MARKER))
}

export function hasTerminalHistoryRecoveryProtection(
  basePath: string,
  sessionId: string
): Promise<boolean> {
  return pathExists(join(basePath, getHistorySessionDirName(sessionId), RECOVERY_PROTECTION_MARKER))
}

export async function clearTerminalHistoryRecoveryProtection(dir: string): Promise<void> {
  try {
    await unlink(join(dir, RECOVERY_PROTECTION_MARKER))
  } catch {
    // Leave undeletable markers in place so recovery remains blocked.
  }
}

export async function fingerprintTerminalHistorySession(
  basePath: string,
  sessionId: string
): Promise<TerminalHistoryDirectoryFingerprint> {
  const sessionDir = join(basePath, getHistorySessionDirName(sessionId))
  let entries: string[]
  try {
    entries = (await readdir(sessionDir)).sort()
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }

  const fingerprint = createHash('sha256')
  for (const name of ['.', ...entries]) {
    const stats = await lstat(name === '.' ? sessionDir : join(sessionDir, name))
    fingerprint.update(name)
    fingerprint.update('\0')
    fingerprint.update(
      [stats.dev, stats.ino, stats.mode, stats.size, stats.mtimeMs, stats.ctimeMs].join(':')
    )
    fingerprint.update('\0')
  }
  return fingerprint.digest('hex')
}

export async function quarantineTerminalHistorySession(
  basePath: string,
  sessionId: string,
  expectedFingerprint: TerminalHistoryDirectoryFingerprint
): Promise<string> {
  const actualFingerprint = await fingerprintTerminalHistorySession(basePath, sessionId)
  if (actualFingerprint !== expectedFingerprint) {
    throw new Error('terminal_history_recovery_generation_changed')
  }

  const sessionDir = join(basePath, getHistorySessionDirName(sessionId))
  const ownerDir = getTerminalHistoryQuarantineOwnerDir(basePath, sessionId)
  // Block future writers even if the quarantine rename fails.
  await writeFile(join(sessionDir, RECOVERY_PROTECTION_MARKER), '', { mode: PRIVATE_FILE_MODE })
  await ensurePrivateDirAsync(ownerDir)
  const quarantineDir = join(ownerDir, randomUUID())
  await rename(sessionDir, quarantineDir)
  return quarantineDir
}
