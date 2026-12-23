import { randomBytes } from 'node:crypto'
import { renameSync } from 'node:fs'
import { chmod, mkdir, open, rm, type FileHandle } from 'node:fs/promises'
import { dirname } from 'node:path'
import {
  renameFileWithWindowsRetryAsync,
  retryWindowsRenameWithBackoff
} from '../file-write/windows-retry-file-operations'
import {
  hardenWindowsDirectoryOnce,
  isUnsupportedFsyncError,
  recordPublishedSecureFile,
  writeSecureFile,
  type SecureFileDurability
} from './secure-file'
import { writeRestrictedWindowsFile } from './secure-path-windows-acl'
import {
  createWindowsCredentialStage,
  hardenWindowsCredentialPath
} from './windows-credential-file-io'

type SecureWriteAsyncOptions = {
  durable?: SecureFileDurability
  shouldPublish?: () => boolean
  onPublished?: () => void
}

/** `writeSecureFile` without blocking the thread on the staged write or the disk. Windows creates
 *  the restricted file through a synchronous ACL addon, so non-compatible modes write synchronously there. */
export async function writeSecureFileAsync(
  targetPath: string,
  contents: string,
  options: SecureWriteAsyncOptions = {}
): Promise<boolean> {
  if (process.platform === 'win32') {
    if (options.durable === 'compatible') {
      return writeWindowsStagedFileAsync(targetPath, contents, options)
    }
    return writeSecureFile(targetPath, contents, options)
  }
  const dir = dirname(targetPath)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await chmod(dir, 0o700)
  const tmpFile = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`
  try {
    const handle = await open(tmpFile, 'wx', 0o600)
    try {
      await handle.writeFile(contents, 'utf8')
      // The umask can strip bits from the mode but never add them; chmod sets exactly 0o600.
      await handle.chmod(0o600)
      if (options.durable) {
        await syncHandle(handle, tmpFile, options.durable === 'compatible')
      }
    } finally {
      await handle.close()
    }
    if (options.shouldPublish && !options.shouldPublish()) {
      await rm(tmpFile, { force: true })
      return false
    }
    // Sync so the check above and the publish share a turn: a sign-out's clear cannot land between them.
    renameSync(tmpFile, targetPath)
  } catch (error) {
    await rm(tmpFile, { force: true })
    throw error
  }
  options.onPublished?.()
  if (options.durable) {
    await fsyncDirectoryAsync(dir, options.durable === 'compatible')
  }
  return true
}

type SecureJsonWriteAsyncOptions = {
  shouldPublish?: () => boolean | Promise<boolean>
  onPublished?: () => void
  signal?: AbortSignal
}

/** Durable JSON counterpart of `writeSecureFileAsync` for state files: stages, restricts, fsyncs and
 *  renames off-thread even on Windows, and re-checks admission before each publish attempt. */
export function writeDurableSecureJsonFileAsync(
  targetPath: string,
  value: unknown,
  options: SecureJsonWriteAsyncOptions = {}
): Promise<boolean> {
  return writeDurableJsonFileAsync(targetPath, value, options)
}

async function writeDurableJsonFileAsync(
  targetPath: string,
  value: unknown,
  options: SecureJsonWriteAsyncOptions
): Promise<boolean> {
  const contents = JSON.stringify(value, null, 2)
  const dir = dirname(targetPath)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await (process.platform === 'win32' ? hardenWindowsCredentialPath(dir, true) : chmod(dir, 0o700))
  const tmpFile = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`
  // Admission gates the rename, so an attempt cancelled or invalidated while staging never publishes.
  const admitted = async (): Promise<boolean> =>
    !options.signal?.aborted && (!options.shouldPublish || (await options.shouldPublish()))
  let restricted = true
  try {
    if (!(await admitted())) {
      return false
    }
    if (process.platform === 'win32') {
      restricted = await createWindowsCredentialStage(tmpFile, contents, false)
      const handle = await open(tmpFile, 'r+')
      try {
        await syncHandle(handle, tmpFile, false)
      } finally {
        await handle.close()
      }
    } else {
      const handle = await open(tmpFile, 'wx', 0o600)
      try {
        await handle.writeFile(contents, 'utf8')
        await handle.chmod(0o600)
        await syncHandle(handle, tmpFile, false)
      } finally {
        await handle.close()
      }
    }
    if (!(await renameFileWithWindowsRetryAsync(tmpFile, targetPath, admitted))) {
      await rm(tmpFile, { force: true })
      return false
    }
  } catch (error) {
    await rm(tmpFile, { force: true })
    throw error
  }
  options.onPublished?.()
  await bestEffortFsyncDirectory(dir)
  return restricted
}

async function writeWindowsStagedFileAsync(
  targetPath: string,
  contents: string,
  options: SecureWriteAsyncOptions
): Promise<boolean> {
  const dir = dirname(targetPath)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  hardenWindowsDirectoryOnce(dir)
  const tmpFile = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`
  try {
    const restricted = writeRestrictedWindowsFile(tmpFile, contents, false)
    // FlushFileBuffers requires a write-capable handle on Windows; await off the serving thread.
    const handle = await open(tmpFile, 'r+')
    try {
      await syncHandle(handle, tmpFile, true)
    } finally {
      await handle.close()
    }
    const published = await retryWindowsRenameWithBackoff(() => {
      if (options.shouldPublish && !options.shouldPublish()) {
        return false
      }
      renameSync(tmpFile, targetPath)
      options.onPublished?.()
      recordPublishedSecureFile(targetPath, restricted)
      return true
    })
    if (!published) {
      await rm(tmpFile, { force: true })
      return false
    }
    return restricted
  } catch (error) {
    await rm(tmpFile, { force: true })
    throw error
  }
}

async function syncHandle(
  handle: FileHandle,
  path: string,
  allowUnsupported: boolean
): Promise<void> {
  try {
    await handle.sync()
  } catch (error) {
    if (allowUnsupported && isUnsupportedFsyncError(error)) {
      console.warn(
        `[secure-file] File sync unsupported for ${path}; continuing without flush:`,
        error
      )
      return
    }
    throw error
  }
}

/** Flushes a directory entry off the thread; filesystems without directory fsync are skipped. */
export async function bestEffortFsyncDirectory(directory: string): Promise<void> {
  return fsyncDirectoryAsync(directory, false)
}

async function fsyncDirectoryAsync(directory: string, diagnoseOnly: boolean): Promise<void> {
  if (process.platform === 'win32') {
    return
  }
  try {
    const handle = await open(directory, 'r')
    try {
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (isUnsupportedFsyncError(error)) {
      return
    }
    if (diagnoseOnly) {
      console.warn(`[secure-file] Directory sync failed after publishing to ${directory}:`, error)
      return
    }
    throw error
  }
}
