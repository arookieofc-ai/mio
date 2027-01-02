import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FileEntryWithStats, SFTPWrapper, Stats } from 'ssh2'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../../dispatcher'
import type { RpcRequest } from '../../core'
import { MioRuntimeService } from '../../../mio-runtime'
import {
  advanceSshConnectionGeneration,
  forgetSshConnectionGeneration
} from '../../../../ssh/connection/authority/ssh-connection-generation'
import {
  downloadSshFolder,
  readSshFileChunk,
  type SshFileTransferHost
} from '../../../../ssh/file-transfer/ssh-connection-file-transfers'
import type { SshTarget } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import type * as SshTargetRegistryModule from '../../../../ssh/targets/ssh-target-registry'
import { SSH_METHODS } from './ssh'

const mocks = vi.hoisted(() => ({
  getRegisteredSshState: vi.fn(),
  getSshConnectionManager: vi.fn(),
  getSshTargetRegistryStore: vi.fn(),
  listRegisteredSshTargets: vi.fn()
}))

vi.mock('../../../../ssh/targets/ssh-target-registry', async (importOriginal) => {
  const actual = await importOriginal<typeof SshTargetRegistryModule>()
  return {
    ...actual,
    getRegisteredSshState: mocks.getRegisteredSshState,
    getSshConnectionManager: mocks.getSshConnectionManager,
    getSshTargetRegistryStore: mocks.getSshTargetRegistryStore,
    listRegisteredSshTargets: mocks.listRegisteredSshTargets
  }
})

const runtime = new MioRuntimeService()

function dispatch(method: string, params?: unknown) {
  const dispatcher = new RpcDispatcher({ runtime, methods: SSH_METHODS })
  const request: RpcRequest = { id: 'req-1', authToken: 'tok', method, params }
  return dispatcher.dispatch(request)
}

function createStats(size: number, mtime: number, kind: 'file' | 'dir' | 'symlink'): Stats {
  return {
    mode: 0,
    uid: 0,
    gid: 0,
    size,
    atime: mtime,
    mtime,
    isDirectory: () => kind === 'dir',
    isFile: () => kind === 'file',
    isSymbolicLink: () => kind === 'symlink',
    isBlockDevice: () => false,
    isCharacterDevice: () => false,
    isFIFO: () => false,
    isSocket: () => false
  }
}

function createEntry(
  filename: string,
  kind: 'file' | 'dir' | 'symlink',
  size = 0
): FileEntryWithStats {
  return {
    filename,
    longname: filename,
    attrs: createStats(size, 100, kind)
  }
}

function createTreeSftp(tree: {
  dirs: Record<string, FileEntryWithStats[]>
  files: Record<string, string>
}): SFTPWrapper {
  const handles = new Map<string, { entries: FileEntryWithStats[]; read: boolean }>()
  let handleSeq = 0
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: implements all SFTP methods invoked by downloadFolderViaSftp and readSshFileChunk.
  const sftp = {
    stat: vi.fn((remotePath: string, cb: (err: Error | undefined, stats?: Stats) => void) => {
      if (remotePath in tree.dirs) {
        cb(undefined, createStats(0, 100, 'dir'))
        return
      }
      if (remotePath in tree.files) {
        cb(undefined, createStats(Buffer.byteLength(tree.files[remotePath]), 12, 'file'))
        return
      }
      cb(new Error(`ENOENT: ${remotePath}`))
    }),
    opendir: vi.fn((remotePath: string, cb: (err: Error | undefined, handle?: Buffer) => void) => {
      const entries = tree.dirs[remotePath]
      if (!entries) {
        cb(new Error(`ENOENT: ${remotePath}`))
        return
      }
      const key = `dir-${++handleSeq}`
      handles.set(key, { entries, read: false })
      cb(undefined, Buffer.from(key))
    }),
    readdir: vi.fn(
      (handle: Buffer, cb: (err: Error | undefined, entries?: FileEntryWithStats[]) => void) => {
        const state = handles.get(handle.toString())
        if (!state || state.read) {
          cb(undefined, undefined)
          return
        }
        state.read = true
        cb(undefined, state.entries)
      }
    ),
    open: vi.fn(
      (
        remotePath: string,
        _flags: string,
        cb: (err: Error | undefined, handle?: Buffer) => void
      ) => {
        if (!(remotePath in tree.files)) {
          cb(new Error(`ENOENT: ${remotePath}`))
          return
        }
        cb(undefined, Buffer.from(remotePath))
      }
    ),
    read: vi.fn(
      (
        handle: Buffer,
        buffer: Buffer,
        _offset: number,
        length: number,
        position: number,
        cb: (err: Error | undefined, bytesRead: number) => void
      ) => {
        const content = Buffer.from(tree.files[handle.toString()] ?? '').subarray(
          position,
          position + length
        )
        content.copy(buffer)
        cb(undefined, content.length)
      }
    ),
    fastGet: vi.fn((remotePath: string, localPath: string, cb: (err?: Error | null) => void) => {
      const data = tree.files[remotePath]
      if (data === undefined) {
        cb(new Error(`ENOENT: ${remotePath}`))
        return
      }
      import('node:fs/promises')
        .then(({ writeFile }) => writeFile(localPath, data, 'utf8'))
        .then(
          () => cb(undefined),
          (error) => cb(error instanceof Error ? error : new Error(String(error)))
        )
    }),
    close: vi.fn((handle: Buffer, cb: (err?: Error | null) => void) => {
      handles.delete(handle.toString())
      cb(undefined)
    }),
    end: vi.fn()
  } as unknown as SFTPWrapper
  return sftp
}

function createTransferHost(
  target: SshTarget,
  sftp: SFTPWrapper,
  systemSsh = false
): SshFileTransferHost {
  return {
    target,
    usesSystemSshTransport: () => systemSsh,
    systemOperationSignal: () => new AbortController().signal,
    systemSshBuildArgsOptions: () => ({}),
    sftp: async () => sftp
  }
}

const manualTarget: SshTarget = {
  id: 'ssh-1',
  label: 'Builder',
  host: 'builder.example.com',
  port: 22,
  username: 'ada'
}

describe('SSH file transfer and external editor authority RPCs', () => {
  let scratchDir: string

  beforeEach(async () => {
    vi.clearAllMocks()
    forgetSshConnectionGeneration('ssh-1')
    scratchDir = await mkdtemp(join(tmpdir(), 'mio-ssh-rpc-test-'))
    mocks.getRegisteredSshState.mockReturnValue({ status: 'connected', remotePlatform: 'linux' })
  })

  afterEach(async () => {
    forgetSshConnectionGeneration('ssh-1')
    if (scratchDir) {
      await rm(scratchDir, { recursive: true, force: true })
    }
  })

  it('downloads a nested remote directory tree via ssh.downloadFolder', async () => {
    const sftp = createTreeSftp({
      dirs: {
        '/remote/app': [createEntry('readme.md', 'file', 5), createEntry('nested', 'dir')],
        '/remote/app/nested': [createEntry('index.ts', 'file', 9)]
      },
      files: {
        '/remote/app/readme.md': 'hello',
        '/remote/app/nested/index.ts': 'export {}'
      }
    })
    const host = createTransferHost(manualTarget, sftp)
    mocks.getSshConnectionManager.mockReturnValue({
      getConnection: () => ({
        downloadFolder: (remotePath: string, localPath: string, opts?: { signal?: AbortSignal }) =>
          downloadSshFolder(host, remotePath, localPath, opts)
      })
    })
    const destinationPath = join(scratchDir, 'downloaded-app')

    const response = await dispatch('ssh.downloadFolder', {
      targetId: 'ssh-1',
      dirPath: '/remote/app',
      destinationPath
    })

    expect(response).toMatchObject({ ok: true, result: { downloaded: true } })
    await expect(readFile(join(destinationPath, 'readme.md'), 'utf8')).resolves.toBe('hello')
    await expect(readFile(join(destinationPath, 'nested', 'index.ts'), 'utf8')).resolves.toBe(
      'export {}'
    )
  })

  it('rejects relative destinations and remote symlinks in ssh.downloadFolder', async () => {
    const relative = await dispatch('ssh.downloadFolder', {
      targetId: 'ssh-1',
      dirPath: '/remote/app',
      destinationPath: 'relative/path'
    })
    expect(relative).toMatchObject({ ok: false, error: { code: 'invalid_argument' } })

    const sftp = createTreeSftp({
      dirs: {
        '/remote/app': [createEntry('escape', 'symlink')]
      },
      files: {}
    })
    const host = createTransferHost(manualTarget, sftp)
    mocks.getSshConnectionManager.mockReturnValue({
      getConnection: () => ({
        downloadFolder: (remotePath: string, localPath: string, opts?: { signal?: AbortSignal }) =>
          downloadSshFolder(host, remotePath, localPath, opts)
      })
    })

    const symlinkResult = await dispatch('ssh.downloadFolder', {
      targetId: 'ssh-1',
      dirPath: '/remote/app',
      destinationPath: join(scratchDir, 'symlink-dest')
    })
    expect(symlinkResult).toMatchObject({
      ok: false,
      error: { message: "Cannot download symbolic link 'escape'" }
    })
  })

  it('reads a bounded file chunk and enforces expectedGeneration in ssh.readFileChunk', async () => {
    const generation = advanceSshConnectionGeneration('ssh-1')
    const sftp = createTreeSftp({
      dirs: {},
      files: { '/remote/notes.md': 'hello world' }
    })
    const host = createTransferHost(manualTarget, sftp)
    mocks.getSshConnectionManager.mockReturnValue({
      getConnection: () => ({
        readFileChunk: (remotePath: string, offset: number, length: number) =>
          readSshFileChunk(host, remotePath, offset, length)
      })
    })

    const response = await dispatch('ssh.readFileChunk', {
      targetId: 'ssh-1',
      filePath: '/remote/notes.md',
      offset: 6,
      length: 5,
      expectedGeneration: generation
    })

    expect(response).toMatchObject({
      ok: true,
      result: {
        contentBase64: Buffer.from('world').toString('base64'),
        bytesRead: 5,
        eof: true,
        size: 11,
        mtime: 12_000
      }
    })

    const stale = await dispatch('ssh.readFileChunk', {
      targetId: 'ssh-1',
      filePath: '/remote/notes.md',
      offset: 0,
      length: 5,
      expectedGeneration: generation - 1
    })
    expect(stale).toMatchObject({
      ok: false,
      error: { message: 'SSH connection changed; refresh and try again' }
    })
  })

  it('resolves SSH external editor authorities across config aliases, manual hosts, ports, and error cases', async () => {
    mocks.getSshTargetRegistryStore.mockReturnValue(null)
    await expect(
      dispatch('ssh.resolveExternalEditorAuthority', { targetId: 'ssh-1' })
    ).resolves.toMatchObject({
      ok: true,
      result: { ok: false, reason: 'remote-runtime-unsupported' }
    })

    mocks.getSshTargetRegistryStore.mockReturnValue({})
    mocks.listRegisteredSshTargets.mockReturnValue([
      manualTarget,
      { ...manualTarget, id: 'ssh-alias', configHost: 'devbox', port: 2222 },
      { ...manualTarget, id: 'ssh-port', port: 2222 },
      { ...manualTarget, id: 'ssh-bad', host: 'bad host' }
    ])

    await expect(
      dispatch('ssh.resolveExternalEditorAuthority', { targetId: 'ssh-1' })
    ).resolves.toMatchObject({
      ok: true,
      result: { ok: true, authority: 'ada@builder.example.com' }
    })
    await expect(
      dispatch('ssh.resolveExternalEditorAuthority', { targetId: 'ssh-alias' })
    ).resolves.toMatchObject({
      ok: true,
      result: { ok: true, authority: 'devbox' }
    })
    await expect(
      dispatch('ssh.resolveExternalEditorAuthority', { targetId: 'ssh-port' })
    ).resolves.toMatchObject({
      ok: true,
      result: { ok: false, reason: 'ssh-alias-required', host: 'builder.example.com', port: 2222 }
    })
    await expect(
      dispatch('ssh.resolveExternalEditorAuthority', { targetId: 'ssh-bad' })
    ).resolves.toMatchObject({
      ok: true,
      result: { ok: false, reason: 'ssh-target-invalid' }
    })
    await expect(
      dispatch('ssh.resolveExternalEditorAuthority', { targetId: 'missing' })
    ).resolves.toMatchObject({
      ok: true,
      result: { ok: false, reason: 'ssh-target-not-found' }
    })
  })
})
