import type { ProcessSpec } from '@mio/process-host/process-spec'
import { childProcessHasExited } from '@mio/process-host/process-tree-termination'
import type { MagpieGatewayControlPlaneInfo } from '../../shared/magpie/magpie-types'
import {
  findMagpieBinary,
  resolveMagpieGatewayTarget,
  type MagpieGatewayTarget
} from './magpie-discovery'
import { probeMagpieGateway } from './magpie-gateway-client'
import { launchManagedMagpieChild, type ManagedMagpieChild } from './magpie-managed-child'

const STARTUP_TIMEOUT_MS = 10000
const READY_POLL_INTERVAL_MS = 250

export type ManagedGatewayChild = ManagedMagpieChild

export type StartMagpieGatewayOptions = {
  binaryPath?: string
  timeoutMs?: number
  pollIntervalMs?: number
  findBinaryImpl?: () => Promise<string | null>
  resolveTargetImpl?: () => Promise<MagpieGatewayTarget>
  probeImpl?: (
    baseUrl: string
  ) => Promise<{ reachable: boolean; version: string | null; error: string | null }>
  spawnImpl?: (spec: ProcessSpec) => ManagedGatewayChild
  terminateImpl?: (child: ManagedGatewayChild) => Promise<void>
}

type ManagedGatewayProcess = {
  child: ManagedGatewayChild
  terminate: () => Promise<void>
  baseUrl: string
  port: number
  pid: number | null
  stopRequested: boolean
}

let activeProcess: ManagedGatewayProcess | null = null
let pendingStart: Promise<MagpieGatewayControlPlaneInfo> | null = null
let pendingStop: Promise<MagpieGatewayControlPlaneInfo> | null = null
let abortPendingStart: ((reason: string) => void) | null = null
let lastError: string | null = null

function isProcessAlive(proc: ManagedGatewayProcess | null): proc is ManagedGatewayProcess {
  return (
    proc !== null && !proc.stopRequested && !childProcessHasExited(proc.child) && !proc.child.killed
  )
}

export function getManagedMagpieGatewayState(): MagpieGatewayControlPlaneInfo {
  if (isProcessAlive(activeProcess)) {
    return {
      running: true,
      managedByMio: true,
      baseUrl: activeProcess.baseUrl,
      port: activeProcess.port,
      pid: activeProcess.pid,
      role: 'serve',
      error: null
    }
  }
  return {
    running: false,
    managedByMio: false,
    baseUrl: null,
    port: null,
    pid: null,
    role: null,
    error: lastError
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  })
}

async function launchManagedMagpieGateway(
  options: StartMagpieGatewayOptions
): Promise<MagpieGatewayControlPlaneInfo> {
  const resolveTarget = options.resolveTargetImpl ?? (() => resolveMagpieGatewayTarget())
  const probe = options.probeImpl ?? ((baseUrl: string) => probeMagpieGateway(baseUrl))
  const target = await resolveTarget()

  const existing = await probe(target.baseUrl)
  if (existing.reachable) {
    lastError = null
    return {
      running: true,
      managedByMio: false,
      baseUrl: target.baseUrl,
      port: target.port,
      pid: target.file?.pid ?? null,
      role: target.file?.serves ?? null,
      error: null
    }
  }

  const binary = options.binaryPath ?? (await (options.findBinaryImpl ?? findMagpieBinary)())
  if (!binary) {
    lastError = 'Magpie CLI executable was not found on this machine.'
    throw new Error(lastError)
  }

  const timeoutMs = options.timeoutMs ?? STARTUP_TIMEOUT_MS
  const pollIntervalMs = options.pollIntervalMs ?? READY_POLL_INTERVAL_MS
  const spec: ProcessSpec = {
    program: binary,
    args: ['serve'],
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32'
  }
  const { child, terminate } = launchManagedMagpieChild(spec, options)
  child.stdout?.on('error', () => {})
  child.stderr?.on('error', () => {})
  child.stdout?.resume()
  child.stderr?.resume()

  return await new Promise<MagpieGatewayControlPlaneInfo>((resolve, reject) => {
    let settled = false
    let exitedBeforeReady: string | null = null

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

    const finishReady = (): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(startupTimer)
      abortPendingStart = null
      lastError = null
      const proc: ManagedGatewayProcess = {
        child,
        terminate,
        baseUrl: target.baseUrl,
        port: target.port,
        pid: child.pid ?? null,
        stopRequested: false
      }
      activeProcess = proc
      child.once('exit', (code, signal) => {
        if (activeProcess === proc) {
          activeProcess = null
        }
        if (!proc.stopRequested && code !== 0) {
          lastError = `Magpie gateway exited unexpectedly (${signal ?? code ?? 'unknown'}).`
        }
      })
      resolve(getManagedMagpieGatewayState())
    }

    abortPendingStart = (reason) => finishReject(reason, true)

    const startupTimer = setTimeout(() => {
      finishReject(`Timed out waiting for Magpie gateway (${timeoutMs}ms).`, true)
    }, timeoutMs)
    startupTimer.unref?.()

    child.once('error', (err) => {
      finishReject(err instanceof Error ? err.message : String(err), false)
    })
    child.once('exit', (code, signal) => {
      exitedBeforeReady = `Magpie gateway exited before becoming ready (${signal ?? code ?? 'unknown'})`
      if (!settled) {
        finishReject(exitedBeforeReady, false)
      }
    })

    void (async () => {
      while (!settled && !exitedBeforeReady) {
        const poll = await probe(target.baseUrl).catch(() => ({ reachable: false }))
        if (poll.reachable) {
          finishReady()
          return
        }
        await sleep(pollIntervalMs)
      }
    })()
  })
}

export async function ensureManagedMagpieGateway(
  options: StartMagpieGatewayOptions = {}
): Promise<MagpieGatewayControlPlaneInfo> {
  if (pendingStop) {
    await pendingStop
  }
  if (isProcessAlive(activeProcess)) {
    return getManagedMagpieGatewayState()
  }
  if (pendingStart) {
    return pendingStart
  }
  pendingStart = launchManagedMagpieGateway(options).finally(() => {
    pendingStart = null
  })
  return pendingStart
}

export async function stopManagedMagpieGateway(): Promise<MagpieGatewayControlPlaneInfo> {
  if (pendingStop) {
    return pendingStop
  }
  pendingStop = (async () => {
    if (abortPendingStart) {
      abortPendingStart('Magpie gateway startup was cancelled.')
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
    return getManagedMagpieGatewayState()
  })().finally(() => {
    pendingStop = null
  })
  return pendingStop
}
