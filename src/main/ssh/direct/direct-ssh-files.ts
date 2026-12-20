import { notifyDirectFiles } from './direct-ssh-file-events'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import { randomUUID } from 'node:crypto'
import { posix, win32 } from 'node:path'
import { promisify } from 'node:util'
import type { SFTPWrapper, Stats } from 'ssh2'
import {
  compareDiskWritePrecondition,
  FILE_WRITE_OK,
  FILE_WRITE_UNCHANGED,
  type FileWriteDiskPrecondition,
  type FileWriteResult
} from '../../../shared/file-write/file-write-disk-precondition'
import {
  assertFileReadRange,
  fileRangePage
} from '../../filesystem/local-file-io/local-file-range-read'
import type { LocalFilesystemProvider } from '../../providers/filesystem/local-provider'
import {
  createDirectSftpOperation,
  directSftpRequest,
  readDirectSftpBytes,
  statDirectSftpFile,
  DIRECT_SFTP_TIMEOUT_MS,
  directConnection,
  remotePaths,
  type DirectSshFileOptions
} from './direct-ssh-workspace'
import { MSYS_DRIVE_PATH, readDriveDirectory, workspaceParts } from './direct-ssh-directory'

const missing = (error: unknown) => error instanceof Error && 'code' in error && error.code === 2

const unsupported = (): never => {
  throw new Error('This file operation requires Mio Server.')
}

// Git Bash reports C:\code as /c/code, but Windows OpenSSH SFTP only accepts /C:/code.
async function sftpRoot(sftp: SFTPWrapper, root: string, signal?: AbortSignal) {
  const windows = remotePaths(root) === win32
  const drive = windows ? null : MSYS_DRIVE_PATH.exec(root)
  if (!drive) {
    return windows ? root.replaceAll('\\', '/') : root
  }
  const home = await directSftpRequest<string>(signal, (callback) => sftp.realpath('.', callback))
  return /^\/[A-Za-z]:/.test(home) ? `/${drive[1].toUpperCase()}:${drive[2] ?? '/'}` : root
}

async function authorize(
  sftp: SFTPWrapper,
  root: string,
  file: string,
  allowMissing = false,
  signal?: AbortSignal
) {
  const parts = workspaceParts(root, file)
  let current = await sftpRoot(sftp, root, signal)
  for (const [i, part] of parts.entries()) {
    current = posix.join(current, part)
    const attrs = await directSftpRequest<Stats>(signal, (callback) =>
      sftp.lstat(current, callback)
    ).catch((error: unknown) =>
      allowMissing && i === parts.length - 1 && missing(error) ? null : Promise.reject(error)
    )
    if (attrs?.isSymbolicLink()) {
      throw new Error('SSH workspace symlinks cannot be followed')
    }
  }
  return current
}

async function withFiles<T>(
  id: string,
  task: (sftp: SFTPWrapper, signal?: AbortSignal) => Promise<T>,
  options?: DirectSshFileOptions
): Promise<T> {
  // Every direct SFTP operation needs the historical timeout, including mutations and listings.
  const operation = createDirectSftpOperation(options ?? {})
  let sftp: SFTPWrapper | undefined
  const onAbort = (): void => sftp?.end()
  try {
    sftp = await directConnection(id).sftp(operation.signal)
    operation.signal.addEventListener('abort', onAbort, { once: true })
    const result = await waitForPromiseWithSignal(task(sftp, operation.signal), operation.signal)
    if (operation.signal.aborted) {
      throw operation.isTimedOut() ? operation.timeoutError : operation.signal.reason
    }
    return result
  } catch (error) {
    if (operation.signal.aborted) {
      throw operation.isTimedOut() ? operation.timeoutError : operation.signal.reason
    }
    if (missing(error)) {
      throw Object.assign(new Error('SSH file not found'), { code: 'ENOENT' })
    }
    throw error
  } finally {
    operation.signal.removeEventListener('abort', onAbort)
    operation.dispose()
    sftp?.end()
  }
}

export function readDirectFile(
  id: string,
  root: string,
  file: string,
  limit: number,
  options?: DirectSshFileOptions
) {
  return withFiles(
    id,
    async (sftp, signal) =>
      (
        await readDirectSftpBytes(
          sftp,
          await authorize(sftp, root, file, false, signal),
          limit,
          0,
          false,
          signal
        )
      ).bytes,
    { timeoutMs: options?.timeoutMs ?? DIRECT_SFTP_TIMEOUT_MS, signal: options?.signal }
  )
}

export function readDirectChunk(
  id: string,
  root: string,
  file: string,
  offset: number,
  length: number,
  options?: DirectSshFileOptions
) {
  assertFileReadRange(offset, length)
  return withFiles(
    id,
    async (sftp, signal) => {
      const { bytes, size } = await readDirectSftpBytes(
        sftp,
        await authorize(sftp, root, file, false, signal),
        length,
        offset,
        true,
        signal
      )
      return fileRangePage(bytes, offset, size)
    },
    { timeoutMs: options?.timeoutMs ?? DIRECT_SFTP_TIMEOUT_MS, signal: options?.signal }
  )
}

async function saveText(
  sftp: SFTPWrapper,
  path: string,
  content: string,
  precondition?: FileWriteDiskPrecondition
): Promise<FileWriteResult> {
  const attrs = await promisify(sftp.lstat.bind(sftp))(path).catch((error: unknown) => {
    if (missing(error)) {
      return null
    }
    throw error
  })
  if (attrs && !attrs.isFile()) {
    throw new Error('Expected a regular SSH file')
  }
  const temp = posix.join(posix.dirname(path), `.mio-${randomUUID()}.tmp`)
  const write = (file: string) =>
    new Promise<void>((resolve, reject) =>
      sftp.writeFile(
        file,
        Buffer.from(content),
        { flag: 'wx', mode: attrs ? attrs.mode & 0o777 : 0o600 },
        (err) => (err ? reject(err) : resolve())
      )
    )
  if (!attrs && precondition && !precondition.allowMissing) {
    return { ok: false, diskConflict: 'missing' }
  }
  let renamed = false
  try {
    await write(temp)
    if (attrs && precondition) {
      const current = (await readDirectSftpBytes(sftp, path, 16 * 1024 * 1024)).bytes.toString(
        'utf8'
      )
      const result = compareDiskWritePrecondition(precondition, current, content)
      if (result === 'identical') {
        return FILE_WRITE_UNCHANGED
      }
      if (result) {
        return { ok: false, diskConflict: result }
      }
    }
    const rename = attrs ? sftp.ext_openssh_rename : sftp.rename
    await promisify(rename.bind(sftp))(temp, path)
    renamed = true
    return FILE_WRITE_OK
  } finally {
    if (!renamed) {
      await promisify(sftp.unlink.bind(sftp))(temp).catch(() => undefined)
    }
  }
}

const writes = new Map<string, Promise<void>>()

export function directFilesystem(id: string, root: string): LocalFilesystemProvider {
  const write: LocalFilesystemProvider['writeFileWithDiskPrecondition'] = (
    file,
    content,
    precondition
  ) => {
    const connection = directConnection(id)
    const generation = connection.getConnectGeneration()
    const key = JSON.stringify([id, remotePaths(root).normalize(file).toLowerCase()])
    return runKeyedSerializedOperation(writes, key, () => {
      if (connection !== directConnection(id) || generation !== connection.getConnectGeneration()) {
        throw new Error('SSH connection changed')
      }
      return withFiles(id, async (sftp) =>
        saveText(sftp, await authorize(sftp, root, file, true), content, precondition)
      ).then((result) => {
        if (result === FILE_WRITE_OK) {
          notifyDirectFiles(id, root, { kind: 'update', absolutePath: file })
        }
        return result
      })
    })
  }
  const mkdir = (path: string) =>
    withFiles(id, async (sftp) =>
      promisify(sftp.mkdir.bind(sftp))(await authorize(sftp, root, path, true))
    )
  const binary = (path: string, base64: string, append = false) =>
    withFiles(id, async (sftp) => {
      const target = await authorize(sftp, root, path, true)
      await new Promise<void>((resolve, reject) =>
        sftp.writeFile(
          target,
          Buffer.from(base64, 'base64'),
          { flag: append ? 'a' : 'wx' },
          (err) => (err ? reject(err) : resolve())
        )
      )
    })
  return {
    readDir: async (dir, options) => {
      if (MSYS_DRIVE_PATH.test(root)) {
        const entries = await readDriveDirectory(id, root, dir, options?.includeModifiedTime)
        if (entries) {
          return entries
        }
      }
      return withFiles(id, async (sftp) => {
        const entries = await promisify(sftp.readdir.bind(sftp))(await authorize(sftp, root, dir))
        return entries
          .filter((entry) => entry.filename !== '.' && entry.filename !== '..')
          .map(({ filename, attrs }) => ({
            name: filename,
            isDirectory: attrs.isDirectory(),
            isSymlink: attrs.isSymbolicLink(),
            ...(options?.includeModifiedTime ? { modifiedAtMs: attrs.mtime * 1000 } : {})
          }))
      })
    },
    stat: (file) =>
      withFiles(
        id,
        async (sftp, signal) =>
          statDirectSftpFile(sftp, await authorize(sftp, root, file, false, signal), signal),
        { timeoutMs: DIRECT_SFTP_TIMEOUT_MS }
      ),
    writeFileWithDiskPrecondition: write,
    writeFile: async (file, content) => {
      await write(file, content, undefined)
    },
    writeFileBase64: binary,
    writeFileBase64Chunk: binary,
    createFile: (file) => binary(file, ''),
    createDir: mkdir,
    createDirNoClobber: mkdir,
    renameNoClobber: (from, to) =>
      withFiles(id, async (sftp) => {
        if (!remotePaths(root).relative(root, from)) {
          throw new Error('Cannot rename project root')
        }
        return promisify(sftp.rename.bind(sftp))(
          await authorize(sftp, root, from),
          await authorize(sftp, root, to, true)
        )
      }),
    deletePath: (path) =>
      withFiles(id, async (sftp) => {
        if (!remotePaths(root).relative(root, path)) {
          throw new Error('Cannot delete project root')
        }
        const target = await authorize(sftp, root, path)
        const stat = await promisify(sftp.stat.bind(sftp))(target)
        const remove = stat.isDirectory() ? sftp.rmdir : sftp.unlink
        await promisify(remove.bind(sftp))(target)
      }),
    copy: unsupported,
    readDocPreviewFile: unsupported,
    readDocPreviewFileChunk: unsupported,
    search: unsupported,
    listMarkdownDocuments: unsupported
  }
}
