import { lstat } from 'node:fs/promises'
import { posix } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { toWindowsWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { readNodeFileWithinLimit } from '../../../../shared/file-content/node-bounded-file-reader'
import { isRecord } from '../../../../shared/validation/is-record'
import {
  claudeProfileMarkerPath,
  comparableOwnershipRecord,
  type ClaudeProfileDescriptor
} from '../claude-profile-paths'

/** Only a missing account directory is safe to recreate or forget without an ownership record. */
export async function ownsWslClaudeProfile(
  profile: ClaudeProfileDescriptor,
  requireHome = false
): Promise<boolean> {
  if (profile.target.runtime !== 'wsl') {
    throw new Error('Expected a WSL Claude profile.')
  }
  const { distro } = profile.target
  const path = (file: string) =>
    process.platform === 'win32' ? toWindowsWslUncPath(file, distro) : file
  const folder = posix.dirname(profile.home)
  const root = posix.dirname(folder)
  const invalid = new Error('The WSL Claude profile does not belong to this account.')
  try {
    for (const directory of [posix.dirname(root), root, folder]) {
      if (!(await lstat(path(directory))).isDirectory()) {
        throw invalid
      }
    }
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
  const marker = path(claudeProfileMarkerPath(profile))
  const entry = await lstat(marker)
  if (!entry.isFile() || entry.nlink !== 1) {
    throw invalid
  }
  const { buffer, stats } = await readNodeFileWithinLimit(marker, 4096, { regularFileOnly: true })
  const record: unknown = JSON.parse(buffer.toString('utf8'))
  if (
    entry.dev !== stats.dev ||
    entry.ino !== stats.ino ||
    stats.nlink !== 1 ||
    !isRecord(record) ||
    comparableOwnershipRecord(record.version, record.accountId, record.runtime, record.distro) !==
      comparableOwnershipRecord(profile.version, profile.accountId, 'wsl', distro)
  ) {
    throw invalid
  }
  if (!requireHome) {
    return true
  }
  return lstat(path(profile.home)).then(
    (home) => home.isDirectory(),
    (error: unknown) => {
      if (isDefinitiveAbsence(error)) {
        return false
      }
      throw error
    }
  )
}
