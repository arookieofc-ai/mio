import { StringDecoder } from 'node:string_decoder'
import { spawnProcess } from '@mio/process-host'
import type { SshConnection } from '../../connection/ssh-connection'
import { CONNECT_TIMEOUT_MS } from '../../connection/ssh-connection-timing'
import { createSshOperationAbortError } from '../../connection/ssh-exec-options'
import { trackSshReverseForward } from '../../connection/ssh-reverse-forward-lifecycle'
import type { SshTarget } from '../../../../shared/remote-runtime/ssh/ssh-types'
import { buildForwardProcessSshArgs, type SystemSshBuildArgsOptions } from '../system-ssh-args'
import { findSystemSshAsync } from '../system-ssh-binary'
import { bestErrorLine, waitForSystemSshForwardStop } from './system-ssh-forward-process'
import { insertForwardArgsBeforeDestination } from './system-ssh-forward-arguments'

const LOOPBACK_HOST = '127.0.0.1'
const MAX_STDERR_TAIL_CHARS = 64 * 1024
const ALLOCATED_PORT_LINE =
  /^(?:debug\d*: )?Allocated port (\d+) for remote forward to 127\.0\.0\.1:(\d+)$/
const LISTEN_FAILURE_LINE =
  /^(?:Warning: |Error: |fatal: )?remote port forwarding failed for listen port 0$/
const INVALID_ALLOCATED_PORT_LINE_PREFIX =
  /^(?:Warning: |Error: |fatal: )?Invalid allocated port \d+ for remote forward to 127\.0\.0\.1:(\d+)$/

export function buildSystemSshReverseForwardArgs(
  target: SshTarget,
  localPort: number,
  options?: SystemSshBuildArgsOptions
): string[] {
  const args = buildForwardProcessSshArgs(target, { ...options, logChannelFailures: true })
  return insertForwardArgsBeforeDestination(args, [
    '-N',
    '-o',
    'ExitOnForwardFailure=no',
    '-R',
    `${LOOPBACK_HOST}:0:${LOOPBACK_HOST}:${localPort}`
  ])
}

export function parseSystemSshAllocatedReversePort(line: string, localPort: number): number | null {
  const match = ALLOCATED_PORT_LINE.exec(line.trim())
  if (!match || Number(match[2]) !== localPort) {
    return null
  }
  const remotePort = Number(match[1])
  return remotePort >= 1 && remotePort <= 65535 ? remotePort : null
}

export function isSystemSshReverseForwardFailureLine(line: string, localPort: number): boolean {
  const normalized = line.trim()
  if (LISTEN_FAILURE_LINE.test(normalized)) {
    return true
  }
  const invalidPort = INVALID_ALLOCATED_PORT_LINE_PREFIX.exec(normalized)
  return invalidPort !== null && Number(invalidPort[1]) === localPort
}

export async function openSystemSshReverseForward(
  conn: SshConnection,
  localPort: number,
  signal?: AbortSignal
): Promise<{ remotePort: number; close: () => void; closed: Promise<void> }> {
  if (signal?.aborted) {
    throw createSshOperationAbortError()
  }
  const sshPath = process.env.MIO_SYSTEM_SSH_PATH || (await findSystemSshAsync())
  if (signal?.aborted || conn.isDisposed()) {
    throw createSshOperationAbortError()
  }
  if (!sshPath) {
    throw new Error(
      'No system ssh binary found. Install OpenSSH to use system SSH port forwarding.'
    )
  }
  const args = buildSystemSshReverseForwardArgs(
    conn.getTarget(),
    localPort,
    conn.getSystemSshBuildArgsOptions()
  )
  const child = spawnProcess({
    program: sshPath,
    args,
    stdio: ['ignore', 'ignore', 'pipe']
  })

  let resolveClosed!: () => void
  const closed = new Promise<void>((resolve) => {
    resolveClosed = resolve
  })
  let closedResolved = false
  const markClosed = (): void => {
    if (closedResolved) {
      return
    }
    closedResolved = true
    resolveClosed()
  }

  let resolveStartup!: (port: number) => void
  let rejectStartup!: (error: Error) => void
  const startup = new Promise<number>((resolve, reject) => {
    resolveStartup = resolve
    rejectStartup = reject
  })
  let startupSettled = false
  let stopPromise: Promise<void> | null = null
  let timeoutTimer: ReturnType<typeof setTimeout> | null = null
  let abortListener: (() => void) | null = null
  let untrack: (() => void) | null = null
  const stderrDecoder = new StringDecoder('utf8')
  let stderrTail = ''
  let pendingLine = ''

  const processExited = (): boolean =>
    typeof child.exitCode === 'number' || typeof child.signalCode === 'string'

  const stopTracking = (): void => {
    untrack?.()
    untrack = null
  }

  const clearStartupWait = (): void => {
    if (timeoutTimer !== null) {
      clearTimeout(timeoutTimer)
      timeoutTimer = null
    }
    if (abortListener) {
      signal?.removeEventListener('abort', abortListener)
      abortListener = null
    }
  }

  const stopChild = (): Promise<void> => {
    stopPromise ??= waitForSystemSshForwardStop(child).then(() => {
      stopTracking()
      markClosed()
    })
    return stopPromise
  }

  const failStartup = (error: Error): void => {
    if (startupSettled) {
      return
    }
    startupSettled = true
    clearStartupWait()
    stopTracking()
    if (processExited()) {
      markClosed()
      rejectStartup(error)
      return
    }
    void stopChild().then(() => rejectStartup(error))
  }

  const succeedStartup = (port: number): void => {
    if (startupSettled) {
      return
    }
    startupSettled = true
    clearStartupWait()
    resolveStartup(port)
  }

  const closeForward = (): void => {
    if (!startupSettled) {
      failStartup(createSshOperationAbortError())
      return
    }
    clearStartupWait()
    stopTracking()
    if (processExited()) {
      markClosed()
      return
    }
    void stopChild()
  }

  const appendStderrTail = (text: string): void => {
    stderrTail += text
    if (stderrTail.length > MAX_STDERR_TAIL_CHARS) {
      stderrTail = stderrTail.slice(-MAX_STDERR_TAIL_CHARS)
    }
  }

  const handleLine = (rawLine: string): void => {
    if (startupSettled) {
      return
    }
    const line = rawLine.replace(/\r$/, '').trim()
    if (!line) {
      return
    }
    const allocatedPort = parseSystemSshAllocatedReversePort(line, localPort)
    if (allocatedPort !== null) {
      succeedStartup(allocatedPort)
      return
    }
    if (isSystemSshReverseForwardFailureLine(line, localPort)) {
      failStartup(new Error(`System SSH reverse forward failed: ${line}`))
    }
  }

  const drainPendingLines = (): void => {
    let newlineIndex = pendingLine.indexOf('\n')
    while (newlineIndex !== -1) {
      const line = pendingLine.slice(0, newlineIndex)
      pendingLine = pendingLine.slice(newlineIndex + 1)
      handleLine(line)
      newlineIndex = pendingLine.indexOf('\n')
    }
  }

  const onStderr = (chunk: Buffer): void => {
    const text = stderrDecoder.write(chunk)
    appendStderrTail(text)
    pendingLine += text
    if (pendingLine.length > MAX_STDERR_TAIL_CHARS) {
      pendingLine = pendingLine.slice(-MAX_STDERR_TAIL_CHARS)
    }
    drainPendingLines()
  }

  const flushStderr = (): void => {
    const rest = stderrDecoder.end()
    if (rest) {
      appendStderrTail(rest)
      pendingLine += rest
    }
    drainPendingLines()
    if (pendingLine) {
      handleLine(pendingLine)
      pendingLine = ''
    }
  }

  const onExit = (code: number | null): void => {
    flushStderr()
    clearStartupWait()
    stopTracking()
    markClosed()
    if (!startupSettled) {
      startupSettled = true
      rejectStartup(systemSshReverseForwardError(code, stderrTail))
    }
  }

  const onError = (error: Error): void => {
    clearStartupWait()
    stopTracking()
    if (!startupSettled) {
      startupSettled = true
      markClosed()
      rejectStartup(error)
      return
    }
    if (processExited()) {
      markClosed()
      return
    }
    void stopChild()
  }

  const onAbort = (): void => failStartup(createSshOperationAbortError())

  child.stderr?.on('data', onStderr)
  child.once('exit', onExit)
  child.on('error', onError)
  abortListener = onAbort
  signal?.addEventListener('abort', abortListener, { once: true })
  timeoutTimer = setTimeout(() => {
    failStartup(
      new Error(
        `System SSH reverse forward to 127.0.0.1:${localPort} timed out after ${CONNECT_TIMEOUT_MS}ms`
      )
    )
  }, CONNECT_TIMEOUT_MS)
  untrack = trackSshReverseForward(conn, closeForward)

  const remotePort = await startup
  return {
    remotePort,
    close: closeForward,
    closed
  }
}

function systemSshReverseForwardError(code: number | null, stderr: string): Error {
  const detail = bestErrorLine(stderr)
  return new Error(
    `System SSH reverse forward failed${code !== null ? ` (exit ${code})` : ''}${
      detail ? `: ${detail}` : ''
    }`
  )
}
