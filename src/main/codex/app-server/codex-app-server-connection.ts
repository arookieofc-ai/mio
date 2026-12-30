import type { ProviderRelayLaunch } from '../../provider-relay/provider-relay-launch'
import type { ProviderProcessSpawner } from '../../provider-process/provider-process-spawn'
import { spawnProcess } from '@mio/process-host'
import { spawnManagedProviderProcess } from '../../provider-process/managed-provider-process'
import { openCodexProcess, type CodexChannelProcess } from './codex-app-server-process'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import { withLostProviderOutcome } from '../../provider-process/provider-process-exit-status'
import { buildManagedCodexExitError } from './codex-app-server-exit-error'
import { afterProviderOutputDrains } from '../../provider-process/provider-exit-output-drain'
import {
  initializeCodexAppServerConnection,
  isCodexHandshakeRequestError
} from './codex-app-server-handshake'
import { CodexAppServerHandshakeExitUnprovenError } from './codex-app-server-handshake-exit-proof'
import { CodexAppServerTimeoutError } from './codex-app-server-request-error'
import { createCodexAppServerRecordDispatcher } from './codex-app-server-record-dispatch'
import { createCodexRecordReader } from './codex-agent-message-delta-merging'
import { withProviderRequestTimeout } from '../../provider-process/provider-request-timeout'
import type {
  CodexAppServerConnection,
  CodexAppServerConnectionHandlers
} from './codex-app-server-connection-types'
import { codexConnectionRelay, keptInitializeResult } from './codex-app-server-relay'

// Structured chat needs a persistent transport for approvals and streamed turns.
export type CodexAppServerLaunch = ProviderProcessLaunch & {
  beforeSpawn?: () => Promise<void>
  accountGeneration?: string
}

export const DEFAULT_CODEX_REQUEST_TIMEOUT_MS = 30_000

/** Builds the transport so an owner can record its process before initialization. */
async function connectCodexAppServer(
  launch: CodexAppServerLaunch,
  handlers: CodexAppServerConnectionHandlers = {},
  spawnImpl: ProviderProcessSpawner,
  initialize: boolean,
  relayChatKey?: string,
  external?: CodexChannelProcess,
  relayOptions?: Pick<ProviderRelayLaunch, 'beforeSpawn' | 'only'>
): Promise<CodexAppServerConnection> {
  const { managed, relayed, tree, requestFloor, awaitSpawn } = await openCodexProcess(
    launch,
    () => spawnManagedProviderProcess(launch, { spawnImpl, site: 'codex-app-server-teardown' }),
    relayChatKey,
    external,
    launch.beforeSpawn ? { ...relayOptions, beforeSpawn: launch.beforeSpawn } : relayOptions
  )
  const { child } = managed
  const reattached = relayed?.reattached === true
  const keptInitialize = reattached ? keptInitializeResult(relayed.child) : null

  // A reattached agent already saw the last app's requests; new ids start above them.
  let nextRequestId = requestFloor + 1
  let closing = false
  let closesInFlight = 0
  let exitReported = false
  // Several listeners can report one failure; preserve its first, specific cause.
  let terminalError: Error | null = null

  const buildExitError = (cause?: Error, protocolFailure = false): Error =>
    buildManagedCodexExitError(managed, cause, protocolFailure)

  const dispatcher = createCodexAppServerRecordDispatcher({
    handlers,
    writeResponse,
    previousAppRequestsThrough: requestFloor,
    onProtocolFailure: (error) => {
      handleUnexpectedEnd(error, true)
      void managed.close()
    }
  })

  // Pending calls fail once output drained, so an answer written just before exit still settles
  // its call; the owner is notified only once root exit is proven.
  function handleUnexpectedEnd(cause?: Error, protocolFailure = false): void {
    if (!terminalError) {
      const error = buildExitError(cause, protocolFailure)
      terminalError = error
      handlers.onClose?.(error)
      if (protocolFailure) {
        dispatcher.failPending(error)
      } else {
        afterProviderOutputDrains(child.stdout, () => dispatcher.failPending(error), child)
      }
    }
    withLostProviderOutcome(terminalError, child)
    if (managed.rootVerdict === 'exited' && closesInFlight === 0 && !exitReported) {
      exitReported = true
      handlers.onExit?.(terminalError, { expected: closing })
    }
  }

  child.on('error', (error) => {
    handleUnexpectedEnd(error)
  })
  managed.onExit(() => handleUnexpectedEnd())
  child.stdin.on('error', (error) => {
    // Broken pipes invalidate the transport; during close, fail calls without claiming root exit.
    if (closing) {
      dispatcher.failPending(error)
      return
    }
    handleUnexpectedEnd(error)
    void managed.close()
  })

  const recordReader = createCodexRecordReader({
    stdout: child.stdout,
    onRecord: (parsed, line) => {
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        handlers.onUnhandledFrame?.('frame:invalid-json', line)
        return
      }
      dispatcher.dispatch(parsed as Record<string, unknown>)
    },
    onRejected: (rejected) => {
      if (rejected.kind === 'invalid-json') {
        handlers.onUnhandledFrame?.('frame:invalid-json', rejected.line)
      } else {
        dispatcher.rejectOversized(rejected)
      }
    },
    onFatal: (error) => {
      handleUnexpectedEnd(error, true)
      void managed.close()
    }
  })

  function sendLine(payload: Record<string, unknown>): void {
    child.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  function notify(method: string, params?: Record<string, unknown>): void {
    if (managed.rootVerdict === 'exited' || terminalError) {
      return
    }
    // The kept agent was initialized by the app that started it.
    if (keptInitialize !== null && method === 'initialized') {
      return
    }
    try {
      sendLine(params === undefined ? { method } : { method, params })
    } catch {
      // Fire-and-forget; the next request surfaces a dead child.
    }
  }

  function request(
    method: string,
    params?: Record<string, unknown>,
    options: { timeoutMs?: number | null; onReply?: (result?: unknown) => void } = {}
  ): Promise<unknown> {
    if (closing) {
      return Promise.reject(new Error(`codex app-server connection is closed (${method})`))
    }
    if (terminalError) {
      return Promise.reject(terminalError)
    }
    if (managed.rootVerdict === 'exited') {
      return Promise.reject(buildExitError())
    }
    if (keptInitialize !== null && method === 'initialize') {
      return Promise.resolve(keptInitialize)
    }
    const id = nextRequestId++
    const timeoutMs =
      options.timeoutMs === undefined ? DEFAULT_CODEX_REQUEST_TIMEOUT_MS : options.timeoutMs
    return new Promise<unknown>((resolve, reject) => {
      if (method === 'turn/start' || method === 'turn/steer') {
        external?.beforeTurn?.()
      }
      // Null requests are bounded by their caller; timed requests belong to this call.
      const timer =
        timeoutMs === null
          ? undefined
          : setTimeout(() => {
              dispatcher.timeOutPending(id)
              reject(
                withProviderRequestTimeout(
                  new CodexAppServerTimeoutError(
                    `codex app-server ${method} exceeded ${timeoutMs}ms`
                  ),
                  { method, timeoutMs }
                )
              )
            }, timeoutMs)
      dispatcher.addPending(id, { method, resolve, reject, timer, onReply: options.onReply })
      try {
        sendLine(params === undefined ? { method, id } : { method, id, params })
      } catch (error) {
        dispatcher.deletePending(id)
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  function writeResponse(payload: Record<string, unknown>): void {
    if (
      managed.rootVerdict === 'exited' ||
      terminalError ||
      child.stdin.destroyed ||
      !child.stdin.writable
    ) {
      return
    }
    try {
      sendLine(payload)
    } catch {
      // The turn that asked is already gone with the child.
    }
  }

  function close(): Promise<boolean> {
    if (!closing) {
      handlers.onClose?.(terminalError ?? new Error('codex app-server connection closed'))
    }
    closing ||= managed.rootVerdict !== 'exited'
    closesInFlight += 1
    return managed
      .close(tree)
      .then((result) => {
        if (result.root === 'exited' && !exitReported) {
          exitReported = true
          handlers.onExit?.(terminalError ?? buildExitError(), { expected: closing })
        }
        dispatcher.failPending(new Error('codex app-server connection closed'))
        return result.root === 'exited' || result.killDelivered === true
      })
      .finally(() => {
        closesInFlight -= 1
        if (managed.rootVerdict === 'exited') {
          handleUnexpectedEnd()
        }
      })
  }

  const connection: CodexAppServerConnection = {
    get pid() {
      return child.pid
    },
    get watcherPid() {
      return child.watcherPid
    },
    get closed() {
      return closing || managed.rootVerdict === 'exited' || terminalError !== null
    },
    get processTreeUnproven() {
      const result = connection.closeResult
      return !external && result?.root === 'exited' && result.tree !== 'exited'
    },
    get closeResult() {
      const result = managed.lastCloseResult
      return result && managed.rootVerdict === 'exited'
        ? { ...result, root: 'exited' as const }
        : result
    },
    request,
    notify,
    respond: (id, result) => writeResponse({ id, result }),
    respondWithError: (id, code, message) => writeResponse({ id, error: { code, message } }),
    pauseReading: recordReader.pause,
    resumeReading: recordReader.resume,
    close,
    ...(relayed ? { relay: codexConnectionRelay(relayed.child, reattached, relayed.keep) } : {})
  }

  let handshaking = false
  try {
    // A spawn that failed has no pid; its error is already recorded.
    await awaitSpawn()
    if (child.pid !== undefined) {
      await handlers.onSpawned?.(child.pid)
    } else if (terminalError) {
      throw terminalError
    }
    if (initialize) {
      handshaking = true
      // Direct opens cannot expose the connection for cancellation until initialization finishes.
      await initializeCodexAppServerConnection(connection, 15_000)
    }
  } catch (error) {
    if ((await close()) !== true) {
      throw new CodexAppServerHandshakeExitUnprovenError(connection, error)
    }
    throw !handshaking || isCodexHandshakeRequestError(error)
      ? error
      : buildExitError(error instanceof Error ? error : new Error(String(error)))
  }
  return connection
}

export function connectCodexChannel(
  launch: CodexAppServerLaunch,
  handlers: CodexAppServerConnectionHandlers,
  channel: CodexChannelProcess
): Promise<CodexAppServerConnection> {
  return connectCodexAppServer(launch, handlers, spawnProcess, false, undefined, channel)
}

/** Publishes the transport after its process identity is recorded, before initialization. */
export function spawnCodexAppServerConnection(
  launch: CodexAppServerLaunch,
  handlers: CodexAppServerConnectionHandlers = {},
  spawnImpl: ProviderProcessSpawner = spawnProcess
): Promise<CodexAppServerConnection> {
  return connectCodexAppServer(launch, handlers, spawnImpl, false)
}

/** One chat's own app-server, run under the terminal daemon where it can, so it outlives a restart. */
export function spawnRelayedCodexAppServerConnection(
  chatKey: string,
  options?: Pick<ProviderRelayLaunch, 'beforeSpawn' | 'only'>
): typeof spawnCodexAppServerConnection {
  return (launch, handlers = {}, spawnImpl = spawnProcess) =>
    connectCodexAppServer(launch, handlers, spawnImpl, false, chatKey, undefined, options)
}

export function openCodexAppServerConnection(
  launch: CodexAppServerLaunch,
  handlers: CodexAppServerConnectionHandlers = {},
  spawnImpl: ProviderProcessSpawner = spawnProcess
): Promise<CodexAppServerConnection> {
  return connectCodexAppServer(launch, handlers, spawnImpl, true)
}
