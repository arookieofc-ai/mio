import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import type { SshTarget } from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { SshConnection } from '../../connection/ssh-connection'
import { closeSshReverseForwards } from '../../connection/ssh-reverse-forward-lifecycle'
import {
  buildSystemSshReverseForwardArgs,
  isSystemSshReverseForwardFailureLine,
  parseSystemSshAllocatedReversePort,
  openSystemSshReverseForward
} from './system-ssh-reverse-forward'

const { spawnProcess } = vi.hoisted(() => ({ spawnProcess: vi.fn() }))
vi.mock('@mio/process-host', () => ({ spawnProcess }))

const target: SshTarget = {
  id: 't1',
  label: 'dev',
  source: 'manual',
  host: '203.0.113.7',
  port: 2222,
  username: 'ubuntu'
}

class FakeChild extends EventEmitter {
  readonly stderr = new EventEmitter()
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  readonly kill = vi.fn((signal?: NodeJS.Signals | number): boolean => {
    if (this.exitCode !== null || this.signalCode !== null) {
      return false
    }
    this.signalCode = typeof signal === 'string' ? signal : 'SIGTERM'
    this.emit('exit', null, this.signalCode)
    return true
  })
}

function systemConn(): SshConnection {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the system transport getters read by the reverse forward are needed.
  return {
    isDisposed: () => false,
    getClient: () => null,
    usesSystemSshTransport: () => true,
    getTarget: () => target,
    getSystemSshBuildArgsOptions: () => ({})
  } as unknown as SshConnection
}

function emitAllocatedPort(child: FakeChild, localPort = 11434, remotePort = 41234): void {
  child.stderr.emit(
    'data',
    Buffer.from(`Allocated port ${remotePort} for remote forward to 127.0.0.1:${localPort}\r\n`)
  )
}

afterEach(() => {
  vi.unstubAllEnvs()
  spawnProcess.mockReset()
})

it('builds a standalone reverse forward without touching a persistent master', () => {
  const args = buildSystemSshReverseForwardArgs(target, 11434)
  expect(args[args.indexOf('-S') + 1]).toBe('none')
  expect(args.join(' ')).not.toMatch(/ControlMaster=auto|ControlPath=|ControlPersist=/)
  expect(args).toContain('LogLevel=INFO')
  expect(args).toContain('ExitOnForwardFailure=no')
  const destinationIndex = args.indexOf('--')
  const forwardIndex = args.indexOf('-R')
  expect(forwardIndex).toBeLessThan(destinationIndex)
  expect(args[forwardIndex + 1]).toBe('127.0.0.1:0:127.0.0.1:11434')
})

it('parses only the allocated port for the exact loopback target', () => {
  const line = 'Allocated port 41234 for remote forward to 127.0.0.1:11434\r'
  expect(parseSystemSshAllocatedReversePort(line, 11434)).toBe(41234)
  expect(parseSystemSshAllocatedReversePort(line, 11435)).toBeNull()
  expect(
    parseSystemSshAllocatedReversePort(
      'Allocated port 41234 for remote forward to 127.0.0.1:11434',
      11434
    )
  ).toBe(41234)
  expect(
    parseSystemSshAllocatedReversePort(
      'Allocated port 0 for remote forward to 127.0.0.1:11434',
      11434
    )
  ).toBeNull()
})

it('recognizes refusal and invalid allocation for our requested port', () => {
  expect(
    isSystemSshReverseForwardFailureLine(
      'Warning: remote port forwarding failed for listen port 0',
      11434
    )
  ).toBe(true)
  expect(
    isSystemSshReverseForwardFailureLine(
      'Warning: remote port forwarding failed for listen port 22',
      11434
    )
  ).toBe(false)
  expect(
    isSystemSshReverseForwardFailureLine(
      'Invalid allocated port 70000 for remote forward to 127.0.0.1:11434',
      11434
    )
  ).toBe(true)
  expect(
    isSystemSshReverseForwardFailureLine(
      'Invalid allocated port 70000 for remote forward to 127.0.0.1:11435',
      11434
    )
  ).toBe(false)
})

it('returns the allocated port and resolves closed after explicit teardown', async () => {
  vi.stubEnv('MIO_SYSTEM_SSH_PATH', 'fake-ssh')
  const child = new FakeChild()
  spawnProcess.mockReturnValue(child)
  const conn = systemConn()
  const opening = openSystemSshReverseForward(conn, 11434)
  emitAllocatedPort(child)
  const forward = await opening
  expect(forward.remotePort).toBe(41234)
  expect(spawnProcess).toHaveBeenCalledWith(
    expect.objectContaining({
      program: 'fake-ssh',
      args: expect.arrayContaining(['-R', '127.0.0.1:0:127.0.0.1:11434'])
    })
  )

  forward.close()
  await forward.closed
  expect(child.kill).toHaveBeenCalledWith('SIGTERM')
})

it('rejects a refused remote listen and stops the ssh process', async () => {
  vi.stubEnv('MIO_SYSTEM_SSH_PATH', 'fake-ssh')
  const child = new FakeChild()
  spawnProcess.mockReturnValue(child)
  const opening = openSystemSshReverseForward(systemConn(), 11434)
  child.stderr.emit(
    'data',
    Buffer.from('Warning: remote port forwarding failed for listen port 0\r\n')
  )

  await expect(opening).rejects.toThrow('remote port forwarding failed for listen port 0')
  expect(child.kill).toHaveBeenCalledWith('SIGTERM')
})

it('resolves closed when the ssh process exits after startup', async () => {
  vi.stubEnv('MIO_SYSTEM_SSH_PATH', 'fake-ssh')
  const child = new FakeChild()
  spawnProcess.mockReturnValue(child)
  const opening = openSystemSshReverseForward(systemConn(), 11434)
  emitAllocatedPort(child)
  const forward = await opening

  child.exitCode = 255
  child.emit('exit', 255)
  await forward.closed
})

it('closes a starting reverse forward when its connection tears down', async () => {
  vi.stubEnv('MIO_SYSTEM_SSH_PATH', 'fake-ssh')
  const child = new FakeChild()
  spawnProcess.mockReturnValue(child)
  const conn = systemConn()
  const opening = openSystemSshReverseForward(conn, 11434)

  closeSshReverseForwards(conn)
  await expect(opening).rejects.toThrow('SSH operation was cancelled')
  expect(child.kill).toHaveBeenCalledWith('SIGTERM')
})
