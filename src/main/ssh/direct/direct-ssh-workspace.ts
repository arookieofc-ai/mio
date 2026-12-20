import { hostWorktreeTarget } from '../../../shared/worktree/host-qualified-identity'
import { randomUUID } from 'node:crypto'
import { posix, win32 } from 'node:path'
import { isWindowsAbsolutePathLike } from '../../../shared/file-access/cross-platform-path'
import {
  getRepoExecutionHostId,
  isOwnedSshTargetId,
  toSshExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { DEFAULT_REPO_BADGE_COLOR } from '../../../shared/repository/appearance/repo-badge-color'
import type { Repo } from '../../../shared/repository/repo-types'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { quotePowerShellLiteral } from '../../../shared/shell/launch/powershell-native-argument'
import { getRepoMainWorktreeId } from '../../../shared/worktree/id'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { SshHostNotServedError } from '../../providers/ssh-host-not-served-error'
import { getSshConnectionManager, getSshTargetRegistryStore } from '../targets/ssh-target-registry'
import { isRuntimeOwnedSshTarget } from '../targets/ssh-target-runtime-ownership'
import { browseSshDirectory } from '../filesystem/ssh-remote-directory-browse'
import { execCommand, isSshCommandExitError } from '../remote-exec/remote-exec-command'
import { powerShellCommand } from '../remote-exec/ssh-remote-powershell'
import { createSshOperationAbortError } from '../connection/ssh-exec-options'
import type { SFTPWrapper, Stats } from 'ssh2'

export const DIRECT_SFTP_TIMEOUT_MS = 60_000
export const SSH_SFTP_TIMEOUT_CODE = 'SSH_SFTP_TIMEOUT'

export type DirectSshFileOptions = { signal?: AbortSignal; timeoutMs?: number }

export type DirectSftpOperation = {
  signal: AbortSignal
  timeoutError: Error
  isTimedOut(): boolean
  dispose(): void
}

export function createDirectSftpTimeoutError(timeoutMs: number): Error {
  return Object.assign(new Error(`SSH file operation timed out after ${timeoutMs} ms`), {
    code: SSH_SFTP_TIMEOUT_CODE,
    name: 'SshSftpTimeoutError'
  })
}

export function isDirectSftpTimeout(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code === SSH_SFTP_TIMEOUT_CODE
  )
}

export function createDirectSftpOperation(options: DirectSshFileOptions): DirectSftpOperation {
  const timeoutMs = options.timeoutMs ?? DIRECT_SFTP_TIMEOUT_MS
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw Object.assign(new Error('Invalid SSH file operation timeout'), {
      code: 'SSH_INVALID_FILE_OPTIONS'
    })
  }
  const controller = new AbortController()
  let timedOut = false
  const timeoutError = createDirectSftpTimeoutError(timeoutMs)
  const abort = (): void => controller.abort(createSshOperationAbortError())
  if (options.signal?.aborted) {
    abort()
  } else {
    options.signal?.addEventListener('abort', abort, { once: true })
  }
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(timeoutError)
  }, timeoutMs)
  return {
    signal: controller.signal,
    timeoutError,
    isTimedOut: () => timedOut,
    dispose: () => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
    }
  }
}

type SftpRequestCallback<T> = (error: Error | null | undefined, value: T) => void

export function directSftpRequest<T>(
  signal: AbortSignal | undefined,
  register: (callback: SftpRequestCallback<T>) => void
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason)
  }
  const pending = new Promise<T>((resolve, reject) => {
    try {
      register((error, value) => {
        if (error) {
          reject(error)
        } else {
          resolve(value)
        }
      })
    } catch (error) {
      reject(error)
    }
  })
  return waitForPromiseWithSignal(pending, signal)
}

export async function readDirectSftpBytes(
  sftp: SFTPWrapper,
  path: string,
  limit: number,
  offset = 0,
  chunk = false,
  signal?: AbortSignal
) {
  const stat = await directSftpRequest<Stats>(signal, (callback) => sftp.stat(path, callback))
  if (!stat.isFile()) {
    throw new Error('Expected a regular SSH file')
  }
  if (!chunk && stat.size > limit) {
    throw new Error('file_too_large')
  }
  const size = Math.min(limit, Math.max(0, stat.size - offset))
  const bytes = Buffer.alloc(size)
  if (size) {
    const handle = await directSftpRequest<Buffer>(signal, (callback) =>
      sftp.open(path, 'r', callback)
    )
    let failed: unknown
    try {
      let position = 0
      while (position < size) {
        const count = await directSftpRequest<number>(signal, (callback) =>
          sftp.read(
            handle,
            bytes,
            position,
            Math.min(32768, size - position),
            offset + position,
            (error, bytesRead) => callback(error, bytesRead)
          )
        )
        if (!count) {
          throw new Error('SSH file changed while reading')
        }
        position += count
      }
    } catch (error) {
      failed = error
    }
    let closeFailure: unknown
    try {
      await directSftpRequest<void>(signal, (callback) =>
        sftp.close(handle, (error) => callback(error, undefined))
      )
    } catch (error) {
      closeFailure = error
    }
    if (failed) {
      throw failed
    }
    if (closeFailure) {
      throw closeFailure
    }
  }
  return { bytes, size: stat.size }
}

export async function statDirectSftpFile(sftp: SFTPWrapper, path: string, signal?: AbortSignal) {
  const attrs = await directSftpRequest<Stats>(signal, (callback) => sftp.stat(path, callback))
  return {
    type: attrs.isDirectory() ? ('directory' as const) : ('file' as const),
    size: attrs.size,
    mtime: attrs.mtime * 1000
  }
}

export function isDirectSshTarget(id: string): boolean {
  const target = getSshTargetRegistryStore()?.getTarget(id)
  return (
    !!target && !target.miodFence && !isOwnedSshTargetId(id) && !isRuntimeOwnedSshTarget(target)
  )
}

export function directConnection(id: string) {
  const connection = getSshConnectionManager()?.getConnection(id)
  if (!isDirectSshTarget(id) || connection?.getState().status !== 'connected') {
    throw new SshHostNotServedError(id)
  }
  return connection
}

export function remotePaths(root: string) {
  return isWindowsAbsolutePathLike(root) ? win32 : posix
}

export function directShellCommand(root: string, command: string, interactive = false) {
  if (remotePaths(root) === win32) {
    return powerShellCommand(
      [
        "$ErrorActionPreference = 'Stop'",
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        `Set-Location -LiteralPath ${quotePowerShellLiteral(root)}`,
        command,
        interactive ? '' : 'if ($null -ne $LASTEXITCODE) {exit $LASTEXITCODE}'
      ].join('\n')
    )
  }
  return `cd ${quotePosixShell(root)} || exit 1\n${command}`
}

export function runDirectCommand(
  id: string,
  root: string,
  command: string,
  options?: { signal?: AbortSignal; timeoutMs?: number; onStderr?: (data: string) => void }
) {
  return execCommand(directConnection(id), directShellCommand(root, command), {
    ...options,
    wrapCommand: remotePaths(root) !== win32
  })
}

export function directGit(
  id: string,
  root: string,
  args: readonly string[],
  options?: { signal?: AbortSignal; timeoutMs?: number; onStderr?: (data: string) => void }
) {
  const quote = remotePaths(root) === win32 ? quotePowerShellLiteral : quotePosixShell
  return runDirectCommand(
    id,
    root,
    `git --no-pager ${args.map((arg) => quote(arg)).join(' ')}`,
    options
  )
}

export type DirectSshProjectRequest = {
  connectionId: string
  remotePath: string
  displayName?: string
  kind?: 'git' | 'folder'
}

export async function registerDirectProject(
  store: RuntimeStore,
  args: DirectSshProjectRequest
): Promise<Repo> {
  const { connectionId, remotePath, kind = 'git' } = args
  const connection = directConnection(connectionId)
  const generation = connection.getConnectGeneration()
  const listing = await browseSshDirectory(getSshConnectionManager(), connectionId, remotePath)
  const paths = listing.pathFlavor === 'win32' ? win32 : posix
  let root = listing.resolvedPath
  if (kind === 'git') {
    // An empty folder has no .git entry. rev-parse would silently select an ancestor checkout.
    if (listing.entries.length === 0) {
      throw new Error('Not a valid git repository')
    }
    try {
      root = (await directGit(connectionId, root, ['rev-parse', '--show-toplevel'])).replace(
        /\r?\n$/,
        ''
      )
    } catch (error) {
      if (
        isSshCommandExitError(error) &&
        error.exitCode === 128 &&
        /not a git repository/i.test(error.message)
      ) {
        throw new Error('Not a valid git repository')
      }
      throw error
    }
  }
  if (!paths.isAbsolute(root) || /[\r\n\0]/.test(root)) {
    throw new Error('Invalid SSH project root')
  }
  root = paths.normalize(root)
  if (
    directConnection(connectionId) !== connection ||
    connection.getConnectGeneration() !== generation
  ) {
    throw new Error('SSH connection changed')
  }
  const executionHostId = toSshExecutionHostId(connectionId)
  const existing = store
    .getRepos()
    .find(
      (repo) =>
        getRepoExecutionHostId(repo) === executionHostId && paths.relative(repo.path, root) === ''
    )
  if (existing) {
    if (existing.directSsh) {
      return existing
    }
    return store.updateRepo(existing, { directSsh: true }) ?? existing
  }
  const repo: Repo = {
    id: randomUUID(),
    path: root,
    directSsh: true,
    connectionId,
    executionHostId,
    kind,
    displayName: args.displayName?.trim() || paths.basename(root) || root,
    badgeColor: DEFAULT_REPO_BADGE_COLOR,
    addedAt: Date.now()
  }
  store.addRepo(repo)
  store.setWorktreeMeta(
    hostWorktreeTarget({ id: getRepoMainWorktreeId(repo), hostId: executionHostId }),
    {}
  )
  return store.getRepo(repo.id) ?? repo
}
