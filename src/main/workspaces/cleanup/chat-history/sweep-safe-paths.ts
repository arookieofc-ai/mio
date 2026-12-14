import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import {
  isWslShare,
  wslMappedDriveAnswers,
  type WslMappedDriveAnswer
} from '../../../wsl/filesystem/wsl-mapped-drive-last-known'

// A drive remapped longer ago than this can't be told apart by its last read anymore.
const FRESH_MS = 5 * 60_000

/** Drive letters subject to WSL mapping checks; the system drive is always local. */
export function driveLetterForCheck(path: string): string | null {
  const letter = /^([A-Za-z]):(?:[\\/]|$)/.exec(path)?.[1]?.toUpperCase() ?? null
  return letter === 'C' ? null : letter
}

/**
 * Whether cleanup may read or delete the path. A WSL path, a device path, or a drive-letter path
 * whose letter has no fresh read proving it local fails: its reads can boot a distro, and a drive
 * remapped to a WSL share reads absent while the distro is stopped, looking exactly like a gone
 * folder.
 */
export function isSafeCleanupPath(
  path: string,
  answers: readonly WslMappedDriveAnswer[] = wslMappedDriveAnswers()
): boolean {
  if (parseWslUncPath(path) || /^[\\/]{2}[?.][\\/]/.test(path)) {
    return false
  }
  if (/^[A-Za-z]:(?![\\/])/.test(path)) {
    return false
  }
  const letter = driveLetterForCheck(path)
  if (!letter) {
    return true
  }
  const answer = answers.find((candidate) => candidate.letter.toUpperCase() === letter)
  const now = Date.now()
  return (
    answer !== undefined &&
    answer.lookup === 'read' &&
    !isWslShare(answer.share) &&
    answer.at <= now &&
    now - answer.at < FRESH_MS
  )
}

export function areSafeCleanupPaths(
  paths: readonly (string | null | undefined)[],
  answers?: readonly WslMappedDriveAnswer[]
): boolean {
  return paths.every(
    (path) => typeof path === 'string' && path.length > 0 && isSafeCleanupPath(path, answers)
  )
}
