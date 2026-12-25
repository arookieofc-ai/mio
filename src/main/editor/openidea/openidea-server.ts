import { EventEmitter } from 'node:events'
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { hasAppEnvironment, getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import {
  OPENIDEA_PROTOCOL,
  openIdeaServerArtifact
} from '../../../shared/editor/openidea-distribution'
import { spawnProcess } from '@mio/process-host'
import { deleteEnvKeys } from '../../provider-process/provider-process-launch'
import { ownWindowsOpenIdeaDebugger } from './openidea-debugger-windows-job'
import {
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter
} from 'vscode-jsonrpc/node'

let lastExecutable: { key: string; check: Promise<string | undefined> } | undefined

async function executable(path: string): Promise<string | undefined> {
  try {
    if (!(await stat(path)).isFile()) {
      return undefined
    }
    await access(path, constants.X_OK)
    return path
  } catch {
    return undefined
  }
}

export function installedOpenIdeaPath(): string | undefined {
  if (process.env.MIO_OPENIDEA_SERVER || !hasAppEnvironment()) {
    return undefined
  }
  return join(
    getAppEnvironment().getPath('userData'),
    openIdeaServerArtifact(process.platform === 'win32')
  )
}

export function refreshOpenIdeaExecutable(): void {
  lastExecutable = undefined
}

export async function configuredOpenIdeaServer(): Promise<string | undefined> {
  const override = process.env.MIO_OPENIDEA_SERVER
  const profile = installedOpenIdeaPath()
  const bundle =
    !override && hasAppEnvironment() && getAppEnvironment().isPackaged()
      ? join(getAppEnvironment().getAppPath(), openIdeaServerArtifact(process.platform === 'win32'))
      : undefined
  const paths = [override, bundle, profile].filter((path): path is string =>
    Boolean(path && isAbsolute(path))
  )
  const key = paths.join('\0')
  if (lastExecutable?.key !== key) {
    const find = async () => {
      for (const path of paths) {
        if (await executable(path)) {
          return path
        }
      }
      return undefined
    }
    lastExecutable = { key, check: find() }
  }
  const cached = lastExecutable
  const path = await cached.check
  // Another miod sharing this profile can finish an installation between requests.
  if (!path && lastExecutable === cached) {
    lastExecutable = undefined
  }
  return path
}

export function openIdeaErrorDetails(
  error: unknown
): { kind: string; message: string } | undefined {
  if (!(error instanceof Error)) {
    return undefined
  }
  try {
    const details = JSON.parse(error.message)
    return typeof details?.kind === 'string' && typeof details.message === 'string'
      ? details
      : undefined
  } catch {
    return undefined
  }
}

export function startOpenIdeaServer(
  binary: string,
  trustedRoot: string | undefined,
  dedicatedDebugger = false
) {
  const env = { ...process.env }
  deleteEnvKeys(env, ['OPENIDEA_TRUSTED_ROOT'])
  if (trustedRoot) {
    env.OPENIDEA_TRUSTED_ROOT = trustedRoot
  }
  const child = spawnProcess({ program: binary, args: ['--stdio'], stdio: 'pipe', env })
  const terminateDebugger = dedicatedDebugger ? ownWindowsOpenIdeaDebugger(child.pid) : undefined
  const rpc = createMessageConnection(
    new StreamMessageReader(child.stdout),
    new StreamMessageWriter(child.stdin)
  )
  const events = new EventEmitter()
  rpc.onNotification('event', (message) => {
    events.emit('ide-event', message)
  })
  rpc.onNotification('channel', ({ id, data }) => {
    events.emit(`channel:${id}`, data)
  })
  let nextOutputChannel = 0x40000000
  child.stderr.resume()
  let closed = false
  const close = (): void => {
    if (closed) {
      return
    }
    closed = true
    rpc.dispose()
    child.stdin.end()
    if (terminateDebugger?.()) {
      return
    }
    // EOF lets the host shut down language servers before exiting.
    if (child.exitCode === null && child.signalCode === null) {
      const timer = setTimeout(() => child.kill(), 15_000)
      timer.unref()
      child.once('close', () => clearTimeout(timer))
    }
  }
  child.once('error', close)
  child.once('close', close)
  if (terminateDebugger) {
    child.once('exit', close)
  }
  child.stdin.on('error', close)
  rpc.onClose(close)
  rpc.listen()

  async function request<T>(
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number | null = 30_000
  ): Promise<T> {
    if (closed) {
      throw new Error('OpenIDEA server disconnected')
    }
    const timer = timeoutMs === null ? undefined : setTimeout(close, timeoutMs)
    try {
      return await rpc.sendRequest<T>(method, params)
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    pid: child.pid,
    close,
    onClose: rpc.onDispose,
    onEvent<T>(listener: (message: { window: string | null; event: T }) => void) {
      events.on('ide-event', listener)
      return { dispose: () => events.off('ide-event', listener) }
    },
    outputChannel<T>(listener: (data: T) => void) {
      const id = nextOutputChannel++
      const key = `channel:${id}`
      events.on(key, listener)
      return { id, dispose: () => events.off(key, listener) }
    },
    get closed() {
      return closed
    },
    async initialize(): Promise<void> {
      const info = await request<{ protocol: number }>('initialize', { version: OPENIDEA_PROTOCOL })
      if (info.protocol !== OPENIDEA_PROTOCOL) {
        throw new Error(`Unsupported OpenIDEA protocol ${info.protocol}`)
      }
    },
    invoke<T>(cmd: string, args: Record<string, unknown>, timeoutMs?: number | null): Promise<T> {
      return request<T>('invoke', { window: 'main', cmd, args }, timeoutMs)
    }
  }
}
