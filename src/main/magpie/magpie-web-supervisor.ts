import { randomBytes } from 'node:crypto'
import type { ProcessSpec } from '@mio/process-host/process-spec'
import { childProcessHasExited } from '@mio/process-host/process-tree-termination'
import type { MagpieWebControlPlaneInfo } from '../../shared/magpie/magpie-types'
import { stripAnsiEscapeSequences } from '../../shared/terminal/protocol/escape/ansi-escape-sequences'
import { findMagpieBinary } from './magpie-discovery'
import { launchManagedMagpieChild, type ManagedMagpieChild } from './magpie-managed-child'

const STARTUP_TIMEOUT_MS = 10000
const MAX_BUFFER_CHARS = 16384
const WEB_LINK_PATTERN = /(https?:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/\?k=[A-Za-z0-9._~-]+)/

export type ManagedWebChild = ManagedMagpieChild

export type StartMagpieWebOptions = {
  binaryPath?: string
  timeoutMs?: number
  findBinaryImpl?: () => Promise<string | null>
  spawnImpl?: (spec: ProcessSpec) => ManagedWebChild
  terminateImpl?: (child: ManagedWebChild) => Promise<void>
}

type ManagedWebProcess = {
  child: ManagedWebChild
  terminate: () => Promise<void>
  url: string
  port: number
  pid: number | null
  stopRequested: boolean
}

let activeProcess: ManagedWebProcess | null = null
let pendingStart: Promise<MagpieWebControlPlaneInfo> | null = null
let pendingStop: Promise<MagpieWebControlPlaneInfo> | null = null
let abortPendingStart: ((reason: string) => void) | null = null
let lastError: string | null = null

export function parseMagpieWebLink(output: string): { url: string; port: number } | null {
  const plain = stripAnsiEscapeSequences(output)
  const match = WEB_LINK_PATTERN.exec(plain)
  if (!match) {
    return null
  }
  const port = Number(match[2])
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null
  }
  return { url: match[1], port }
}

function isProcessAlive(proc: ManagedWebProcess | null): proc is ManagedWebProcess {
  return (
    proc !== null && !proc.stopRequested && !childProcessHasExited(proc.child) && !proc.child.killed
  )
}

export function getManagedMagpieWebState(): MagpieWebControlPlaneInfo {
  if (isProcessAlive(activeProcess)) {
    return {
      running: true,
      managedByMio: true,
      url: activeProcess.url,
      port: activeProcess.port,
      pid: activeProcess.pid,
      error: null
    }
  }
  return {
    running: false,
    managedByMio: false,
    url: null,
    port: null,
    pid: null,
    error: lastError
  }
}

async function launchManagedMagpieWeb(
  options: StartMagpieWebOptions
): Promise<MagpieWebControlPlaneInfo> {
  const binary = options.binaryPath ?? (await (options.findBinaryImpl ?? findMagpieBinary)())
  if (!binary) {
    lastError = 'Magpie CLI executable was not found on this machine.'
    throw new Error(lastError)
  }

  const webKey = randomBytes(16).toString('hex')
  const timeoutMs = options.timeoutMs ?? STARTUP_TIMEOUT_MS
  const spec: ProcessSpec = {
    program: binary,
    args: ['web', '--addr', '127.0.0.1:0', '--no-open', '--gateway'],
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      MAGPIE_WEB_KEY: webKey
    }
  }
  const { child, terminate } = launchManagedMagpieChild(spec, options)
  child.stdout?.on('error', () => {})
  child.stderr?.on('error', () => {})

  return await new Promise<MagpieWebControlPlaneInfo>((resolve, reject) => {
    let settled = false
    let outputBuffer = ''

    const finishReject = (message: string, killChild: boolean): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(startupTimer)
      abortPendingStart = null
      lastError = message
      if (killChild) {
        void terminate()
      }
      reject(new Error(message))
    }

    abortPendingStart = (reason) => finishReject(reason, true)

    const startupTimer = setTimeout(() => {
      finishReject(`Timed out waiting for Magpie Web UI (${timeoutMs}ms).`, true)
    }, timeoutMs)
    startupTimer.unref?.()

    const handleChunk = (chunk: Buffer | string): void => {
      if (settled) {
        return
      }
      outputBuffer = (outputBuffer + chunk.toString()).slice(-MAX_BUFFER_CHARS)
      const parsed = parseMagpieWebLink(outputBuffer)
      if (!parsed) {
        return
      }
      settled = true
      clearTimeout(startupTimer)
      abortPendingStart = null
      lastError = null
      const proc: ManagedWebProcess = {
        child,
        terminate,
        url: parsed.url,
        port: parsed.port,
        pid: child.pid ?? null,
        stopRequested: false
      }
      activeProcess = proc
      child.once('exit', (code, signal) => {
        if (activeProcess === proc) {
          activeProcess = null
        }
        if (!proc.stopRequested && code !== 0) {
          lastError = `Magpie Web UI exited unexpectedly (${signal ?? code ?? 'unknown'}).`
        }
      })
      resolve(getManagedMagpieWebState())
    }

    child.stdout?.on('data', handleChunk)
    child.stderr?.on('data', handleChunk)
    child.once('error', (err) => {
      finishReject(err instanceof Error ? err.message : String(err), false)
    })
    child.once('exit', (code, signal) => {
      if (settled) {
        return
      }
      const tail = stripAnsiEscapeSequences(outputBuffer).trim()
      const detail = tail ? `: ${tail}` : ''
      finishReject(
        `Magpie Web UI exited before becoming ready (${signal ?? code ?? 'unknown'})${detail}`,
        false
      )
    })
  })
}

export async function ensureManagedMagpieWeb(
  options: StartMagpieWebOptions = {}
): Promise<MagpieWebControlPlaneInfo> {
  if (pendingStop) {
    await pendingStop
  }
  if (isProcessAlive(activeProcess)) {
    return getManagedMagpieWebState()
  }
  if (pendingStart) {
    return pendingStart
  }
  pendingStart = launchManagedMagpieWeb(options).finally(() => {
    pendingStart = null
  })
  return pendingStart
}

export async function stopManagedMagpieWeb(): Promise<MagpieWebControlPlaneInfo> {
  if (pendingStop) {
    return pendingStop
  }
  pendingStop = (async () => {
    if (abortPendingStart) {
      abortPendingStart('Magpie Web UI startup was cancelled.')
    }
    if (pendingStart) {
      await pendingStart.catch(() => undefined)
    }
    const proc = activeProcess
    if (proc) {
      proc.stopRequested = true
      await proc.terminate()
      if (activeProcess === proc) {
        activeProcess = null
      }
    }
    lastError = null
    return getManagedMagpieWebState()
  })().finally(() => {
    pendingStop = null
  })
  return pendingStop
}
