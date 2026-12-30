import type { ChildProcess } from 'node:child_process'
import { beginDesktopHelper } from '../../runtime/bun-aot/desktop-aot-runtime'
import {
  AI_VAULT_SERVICE_READY_TIMEOUT_MS,
  attachAiVaultServiceChild,
  stopAiVaultServiceChild,
  type AiVaultServiceClientOptions,
  type AiVaultServiceReadyWaiter
} from './session-scanner-service-client-state'
import {
  isAiVaultServiceChildMessage,
  type AiVaultServiceChildMessage
} from './session-scanner-service-protocol'

export function startScannerService(
  options: AiVaultServiceClientOptions,
  afterOutOfMemory: boolean,
  handlers: {
    attach: (child: ChildProcess, waiter: AiVaultServiceReadyWaiter) => void
    isCurrent: (child: ChildProcess) => boolean
    onMessage: (message: AiVaultServiceChildMessage) => void
    onFault: (error: Error) => void
  }
): Promise<ChildProcess> {
  let helper = afterOutOfMemory ? undefined : beginDesktopHelper('scanner')

  function spawn(): ChildProcess {
    try {
      return options.processFactory({ afterOutOfMemory, helperProgram: helper?.program })
    } catch (error) {
      if (!helper) {
        throw error
      }
      helper.failed('spawn')
      helper = undefined
      return options.processFactory({ afterOutOfMemory })
    }
  }

  let current = spawn()
  const waiter = createAiVaultServiceReadyWaiter(AI_VAULT_SERVICE_READY_TIMEOUT_MS, () =>
    fail(current, new Error('AI Vault service did not become ready.'))
  )

  function fail(child: ChildProcess, error: Error): void {
    if (!handlers.isCurrent(child)) {
      return
    }
    if (!helper) {
      handlers.onFault(error)
      return
    }
    helper.failed(
      'startup',
      child.exitCode !== null && child.exitCode >= 0 ? child.exitCode : undefined
    )
    helper = undefined
    try {
      current = spawn()
    } catch (cause) {
      handlers.onFault(cause instanceof Error ? cause : new Error(String(cause)))
      return
    }
    // Both lanes and outstanding invalidations must observe the same replacement child.
    stopAiVaultServiceChild(child, false)
    waiter.restartDeadline()
    attach(current)
  }

  function attach(child: ChildProcess): void {
    handlers.attach(child, waiter)
    try {
      attachAiVaultServiceChild(child, options.init(), {
        onMessage(message) {
          if (!handlers.isCurrent(child)) {
            return
          }
          if (!isAiVaultServiceChildMessage(message)) {
            fail(child, new Error('AI Vault service sent a malformed message.'))
            return
          }
          if (message.type === 'ready') {
            helper?.ready()
            helper = undefined
          }
          handlers.onMessage(message)
        },
        onFault: (error) => fail(child, error),
        onStderr: options.onStderr
      })
    } catch (error) {
      fail(child, error instanceof Error ? error : new Error(String(error)))
    }
  }

  attach(current)
  return waiter.promise
}

const READY_TIMER_LATE_MS = 1_000

function createAiVaultServiceReadyWaiter(
  timeoutMs: number,
  onTimeout: () => void
): AiVaultServiceReadyWaiter & { restartDeadline: () => void } {
  const { promise, resolve, reject } = Promise.withResolvers<ChildProcess>()
  let armedAt = performance.now()

  function restartDeadline(): void {
    armedAt = performance.now()
    timer.refresh()
  }

  const timer = setTimeout(() => {
    // When main was blocked or asleep, the ready message may still be queued.
    if (performance.now() - armedAt > timeoutMs + READY_TIMER_LATE_MS) {
      restartDeadline()
      return
    }
    onTimeout()
  }, timeoutMs)
  timer.unref?.()
  return { promise, resolve, reject, timer, restartDeadline }
}
