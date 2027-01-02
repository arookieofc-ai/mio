import { fork, type ChildProcess } from 'node:child_process'
import { access } from 'node:fs/promises'
import type { ComputerActionCapabilityMethod } from '../../../shared/computer/computer-action-capability'
import { isNonNullObject } from '../../../shared/validation/is-record'
import {
  rejectComputerRequests,
  settleComputerRequest,
  type ComputerProviderResponse,
  type PendingComputerRequest,
  type ComputerProviderResults
} from '../computer-provider-requests'
import type {
  ComputerActionResult,
  ComputerLaunchAppResult,
  ComputerListAppsResult,
  ComputerListWindowsResult,
  ComputerProviderCapabilities,
  ComputerSnapshotResult
} from '../../../shared/computer/computer-use-runtime-types'
import {
  normalizeComputerActionResult,
  rejectContradictedComputerAction
} from '../action-contracts/computer-action-verification-normalization'
import { isComputerSidecarDiagnostic, logComputerDiagnostic } from './computer-sidecar-diagnostics'
import { validateComputerSidecarPasteText } from '../action-contracts/computer-sidecar-paste-validation'
import { RuntimeClientError } from '../runtime-client-error'
import { assertTeamAllowsComputerUse } from '../computer-team-policy'
import { getForkedChildEntryPath } from '../../worker-threads/forked-child-entry-path'
import { getAppEnvironment, hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { COMPUTER_SIDECAR_DEV_BUILD_ENV } from './computer-sidecar-dev-build-env'

// Bundled beside miod.js on servers and under out/main on desktop.
export const COMPUTER_SIDECAR_ENTRY_FILENAME = 'computer-sidecar.js'

type SidecarResults = ComputerProviderResults & { capabilities: ComputerProviderCapabilities }
type ComputerSidecarMethod = keyof SidecarResults

type ComputerSidecarRequest = {
  id: number
  method: ComputerSidecarMethod
  params: unknown
}

const REQUEST_TIMEOUT_MS = 60_000
let sidecar: ComputerSidecarProcess | null = null

// Suppress stale child errors without retaining the owner or crashing the process.
function ignoreStaleChildError(): void {}

export async function callComputerSidecarListApps(): Promise<ComputerListAppsResult> {
  return await getComputerSidecar().call('listApps', {})
}

export async function callComputerSidecarCapabilities(): Promise<ComputerProviderCapabilities> {
  return await getComputerSidecar().call('capabilities', {})
}

export async function callComputerSidecarLaunchApp(
  params: unknown
): Promise<ComputerLaunchAppResult> {
  return await getComputerSidecar().call('launchApp', params)
}

export async function callComputerSidecarListWindows(
  params: unknown
): Promise<ComputerListWindowsResult> {
  return await getComputerSidecar().call('listWindows', params)
}

export async function callComputerSidecarSnapshot(
  params: unknown
): Promise<ComputerSnapshotResult> {
  return await getComputerSidecar().call('getAppState', params)
}

export async function callComputerSidecarAction(
  method: ComputerActionCapabilityMethod,
  params: unknown
): Promise<ComputerActionResult> {
  const validation = validateComputerSidecarPasteText(method, params)
  if (validation) {
    await validation
  }
  return rejectContradictedComputerAction(
    normalizeComputerActionResult(await getComputerSidecar().call(method, params))
  )
}

function getComputerSidecar(): ComputerSidecarProcess {
  assertTeamAllowsComputerUse()
  if (!sidecar) {
    sidecar = new ComputerSidecarProcess(getForkedChildEntryPath(COMPUTER_SIDECAR_ENTRY_FILENAME))
  }
  return sidecar
}

export function computerSidecarMissingMessage(entryPath: string): string {
  return `Computer use isn't available on this host: its Mio install has no computer-use sidecar (${entryPath}). On an Mio server installed before computer use shipped with it, update or reprovision the server.`
}

class ComputerSidecarProcess {
  private child: ChildProcess | null = null
  private childListenerCleanup: (() => void) | null = null
  private nextId = 1
  private pending = new Map<number, PendingComputerRequest>()
  private queueTail: Promise<void> | null = null
  private queueGeneration = 0

  constructor(private readonly entryPath: string) {}

  call<M extends ComputerSidecarMethod>(method: M, params: unknown): Promise<SidecarResults[M]>
  call(method: ComputerSidecarMethod, params: unknown): Promise<unknown> {
    const generation = this.queueGeneration
    const run = () => {
      if (generation !== this.queueGeneration) {
        throw new RuntimeClientError(
          'accessibility_error',
          'computer sidecar queue was invalidated; retry the computer-use request'
        )
      }
      return this.send(method, params)
    }
    const result = this.queueTail ? this.queueTail.then(run, run) : run()
    const tail = result.then(
      () => undefined,
      () => undefined
    )
    this.queueTail = tail
    void tail.finally(() => {
      if (this.queueTail === tail) {
        this.queueTail = null
      }
    })
    return result
  }

  private async send(method: ComputerSidecarMethod, params: unknown): Promise<unknown> {
    const child = await this.ensureStarted()
    if (!child.send) {
      const error = new RuntimeClientError(
        'accessibility_error',
        'computer sidecar IPC is unavailable'
      )
      this.failActiveChild(child, error)
      throw error
    }
    const id = this.nextId++
    const request: ComputerSidecarRequest = { id, method, params }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.shutdown()
        reject(new RuntimeClientError('action_timeout', `computer sidecar ${method} timed out`))
      }, REQUEST_TIMEOUT_MS)

      this.pending.set(id, { resolve, reject, timer })
      child.send(request, (error) => {
        if (!error) {
          return
        }
        const wrapped = new RuntimeClientError('accessibility_error', error.message)
        if (this.child === child) {
          this.failActiveChild(child, wrapped)
          return
        }
        clearTimeout(timer)
        this.pending.delete(id)
        reject(wrapped)
      })
    })
  }

  shutdown(): void {
    const child = this.child
    this.child = null
    this.queueGeneration++
    this.cleanupActiveChildListeners()
    rejectComputerRequests(
      this.pending,
      () => new RuntimeClientError('accessibility_error', 'computer sidecar shut down')
    )
    child?.kill('SIGTERM')
  }

  private async ensureStarted(): Promise<ChildProcess> {
    if (this.child && !this.child.killed) {
      return this.child
    }
    this.cleanupActiveChildListeners()
    this.child = null
    // Report the missing entry path before fork reduces it to an opaque exit code.
    try {
      await access(this.entryPath)
    } catch {
      throw new RuntimeClientError(
        'unsupported_capability',
        computerSidecarMissingMessage(this.entryPath)
      )
    }

    const child = fork(this.entryPath, [], {
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        MIO_COMPUTER_SIDECAR: '1',
        [COMPUTER_SIDECAR_DEV_BUILD_ENV]:
          hasAppEnvironment() && !getAppEnvironment().isPackaged() ? '1' : '0'
      },
      ...(process.platform === 'win32' ? { windowsHide: true } : {})
    })

    const onMessage = (message: unknown) => {
      if (this.child === child) {
        this.handleMessage(message)
      }
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      this.handleExit(child, code, signal)
    const onError = (error: Error) => this.handleError(child, error)

    child.on('message', onMessage)
    child.on('exit', onExit)
    child.on('error', onError)
    this.childListenerCleanup = () => {
      child.off('message', onMessage)
      child.off('exit', onExit)
      child.off('error', onError)
      child.off('error', ignoreStaleChildError)
      child.on('error', ignoreStaleChildError)
    }
    this.child = child
    return child
  }

  private handleMessage(message: unknown): void {
    if (isComputerSidecarDiagnostic(message)) {
      logComputerDiagnostic(message.message)
      return
    }
    if (!isSidecarResponse(message)) {
      return
    }
    settleComputerRequest(this.pending, message)
  }

  private handleExit(
    child: ChildProcess,
    code: number | null,
    signal: NodeJS.Signals | null
  ): void {
    // Ignore stale exits so they cannot reject the replacement's requests.
    if (this.child !== child) {
      return
    }
    this.cleanupActiveChildListeners()
    this.child = null
    this.queueGeneration++
    const detail = signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`
    const error = new RuntimeClientError(
      'accessibility_error',
      `computer sidecar exited with ${detail}`
    )
    rejectComputerRequests(this.pending, error)
  }

  private handleError(child: ChildProcess, error: Error): void {
    // Ignore late errors from a replaced sidecar.
    if (this.child !== child) {
      return
    }
    this.cleanupActiveChildListeners()
    // Restart on the next request after an active transport failure.
    this.failActiveChild(child, new RuntimeClientError('accessibility_error', error.message))
  }

  private failActiveChild(child: ChildProcess, error: RuntimeClientError): void {
    this.cleanupActiveChildListeners()
    this.child = null
    this.queueGeneration++
    child.kill('SIGTERM')
    rejectComputerRequests(this.pending, error)
  }

  private cleanupActiveChildListeners(): void {
    const cleanup = this.childListenerCleanup
    this.childListenerCleanup = null
    cleanup?.()
  }
}

function isSidecarResponse(message: unknown): message is ComputerProviderResponse {
  return (
    isNonNullObject(message) && typeof message.id === 'number' && typeof message.ok === 'boolean'
  )
}
