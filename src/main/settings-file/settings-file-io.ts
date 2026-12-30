import { constants } from 'node:fs'
import { access, chmod, link, lstat, readFile, realpath, rename, rm, stat } from 'node:fs/promises'
import {
  durableWriteTempPath,
  writeFileDurableIfCurrent,
  writeTempFileDurable
} from '../filesystem/durable-file-write'
import { isHardLinkUnsupported } from '../filesystem/hard-link-unsupported-error'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'

export type SettingsFileRead =
  | { kind: 'ok'; text: string }
  /** `text` is set when the file exists but is blank: a cut-off save, not "use every default". */
  | { kind: 'missing'; text?: string }
  | { kind: 'unreadable'; error?: string }

function errorCode(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined
}

export async function readSettingsFile(path: string): Promise<SettingsFileRead> {
  try {
    const text = await readFile(path, 'utf8')
    return text.trim() === '' ? { kind: 'missing', text } : { kind: 'ok', text }
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      // A link to a dotfiles folder that is not there yet must not read as "no settings".
      const isLink = await lstat(path).then(
        (entry) => entry.isSymbolicLink(),
        () => false
      )
      return isLink
        ? { kind: 'unreadable', error: 'The file it links to does not exist' }
        : { kind: 'missing' }
    }
    return { kind: 'unreadable', error: error instanceof Error ? error.message : String(error) }
  }
}

/** Two Mio processes on one computer can share the file. The lock sits beside the link itself. */
export function withSettingsFileLock<T>(path: string, run: () => Promise<T>): Promise<T> {
  return withFileTransactionLock(path, run)
}

/** Creates the file unless another program just did. Mio's own processes hold the lock. */
async function publishNewFile(temp: string, path: string): Promise<boolean> {
  try {
    await link(temp, path)
    return true
  } catch (error) {
    if (errorCode(error) === 'EEXIST') {
      return false
    }
    if (!isHardLinkUnsupported(error)) {
      throw error
    }
  }
  if ((await readSettingsFile(path)).kind !== 'missing') {
    return false
  }
  await rename(temp, path)
  return true
}

/** Replaces the file, through any link, only while it still holds `expected` (null: no file). */
export async function replaceSettingsFile(
  path: string,
  text: string,
  expected: string | null
): Promise<boolean> {
  if (expected === null) {
    const temp = durableWriteTempPath(path)
    try {
      await writeTempFileDurable(temp, text)
      return await publishNewFile(temp, path)
    } finally {
      await rm(temp, { force: true }).catch(() => {})
    }
  }
  const target = await realpath(path)
  // Renaming over a read-only file would succeed; respect the permission instead.
  await access(target, constants.W_OK)
  const mode = (await stat(target)).mode & 0o777
  const temp = durableWriteTempPath(target)
  return writeFileDurableIfCurrent(
    temp,
    target,
    text,
    async () => {
      await chmod(temp, mode)
      const latest = await readSettingsFile(path)
      return (
        latest.kind !== 'unreadable' &&
        latest.text === expected &&
        (await realpath(path)) === target
      )
    },
    mode
  )
}
