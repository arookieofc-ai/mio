import { connect, type Socket } from 'node:net'
import type {
  AcceptConnection,
  Client as SshClient,
  ClientChannel,
  RejectConnection,
  TcpConnectionDetails
} from 'ssh2'
import type { SshConnection } from '../connection/ssh-connection'
import { CONNECT_TIMEOUT_MS } from '../connection/ssh-connection-timing'
import { createSshOperationAbortError } from '../connection/ssh-exec-options'
import { trackSshReverseForward } from '../connection/ssh-reverse-forward-lifecycle'
import { registerIncomingForward, watchClientDrop } from './ssh2-reverse-forward-dispatcher'

const LOOPBACK_HOST = '127.0.0.1'

function closeChannel(channel: ClientChannel): void {
  try {
    channel.close()
  } catch {
    /* best-effort cleanup for late ssh2 channels */
  }
}

export function openSsh2ReverseForward(
  conn: SshConnection,
  client: SshClient,
  localPort: number,
  signal?: AbortSignal
): Promise<{ remotePort: number; close: () => void; closed: Promise<void> }> {
  return new Promise((resolve, reject) => {
    let settled = false
    let closed = false
    let remotePort: number | null = null
    let allocatedPort: number | null = null
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null
    let stopDispatching: (() => void) | null = null
    let stopWatchingDrop: (() => void) | null = null
    let stopTracking: (() => void) | null = null
    const activeChannels = new Set<ClientChannel>()
    const activeSockets = new Set<Socket>()
    let resolveClosed!: () => void
    const closedPromise = new Promise<void>((resolvePromise) => {
      resolveClosed = resolvePromise
    })

    function onAbort(): void {
      teardown(createSshOperationAbortError(), true)
    }

    function onClientDrop(): void {
      teardown(new Error('SSH connection closed before the reverse forward was established'))
    }

    function teardown(error?: Error, unforward = false): void {
      if (closed) {
        return
      }
      closed = true
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer)
        timeoutTimer = null
      }
      signal?.removeEventListener('abort', onAbort)
      stopDispatching?.()
      stopDispatching = null
      stopWatchingDrop?.()
      stopWatchingDrop = null
      stopTracking?.()
      stopTracking = null
      for (const socket of activeSockets) {
        try {
          socket.destroy()
        } catch {
          /* best-effort cleanup */
        }
      }
      activeSockets.clear()
      for (const channel of activeChannels) {
        closeChannel(channel)
      }
      activeChannels.clear()
      if (unforward && allocatedPort !== null) {
        try {
          client.unforwardIn(LOOPBACK_HOST, allocatedPort, () => {})
        } catch {
          /* the shared client may already be closed */
        }
      }
      resolveClosed()
      if (!settled) {
        settled = true
        reject(error ?? createSshOperationAbortError())
      }
    }

    function handleIncoming(
      details: TcpConnectionDetails,
      accept: AcceptConnection<ClientChannel>,
      rejectConnection: RejectConnection
    ): void {
      if (details.destPort !== remotePort) {
        return
      }
      if (closed) {
        try {
          rejectConnection()
        } catch {
          /* best-effort rejection for late incoming channels */
        }
        return
      }
      let channel: ClientChannel
      try {
        channel = accept()
      } catch {
        return
      }
      activeChannels.add(channel)
      let socket: Socket | null = null
      let pairClosed = false
      const finishPair = (closeChannelNow: boolean, closeSocketNow: boolean): void => {
        if (pairClosed) {
          return
        }
        pairClosed = true
        activeChannels.delete(channel)
        if (socket) {
          activeSockets.delete(socket)
        }
        if (closeChannelNow) {
          closeChannel(channel)
        }
        if (closeSocketNow) {
          socket?.destroy()
        }
      }
      channel.on('error', () => finishPair(true, true))
      channel.once('close', () => finishPair(false, true))
      let localSocket: Socket
      try {
        localSocket = connect({ host: LOOPBACK_HOST, port: localPort })
      } catch {
        finishPair(true, false)
        return
      }
      socket = localSocket
      activeSockets.add(localSocket)
      localSocket.on('error', () => finishPair(true, true))
      localSocket.once('close', () => finishPair(true, false))
      localSocket.once('connect', () => {
        if (closed || pairClosed) {
          finishPair(true, true)
          return
        }
        localSocket.pipe(channel).pipe(localSocket)
      })
    }

    function onForwardIn(error: Error | undefined, port: number): void {
      if (error) {
        if (!closed) {
          teardown(error, true)
        }
        return
      }
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        if (!closed) {
          teardown(
            new Error(`SSH server returned an invalid reverse-forward port: ${String(port)}`),
            false
          )
        }
        return
      }
      allocatedPort = port
      if (closed) {
        try {
          client.unforwardIn(LOOPBACK_HOST, port, () => {})
        } catch {
          /* the shared client may already be closed */
        }
        return
      }
      try {
        stopDispatching = registerIncomingForward(client, port, handleIncoming)
      } catch (registerError) {
        teardown(
          registerError instanceof Error ? registerError : new Error(String(registerError)),
          true
        )
        return
      }
      remotePort = port
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer)
        timeoutTimer = null
      }
      signal?.removeEventListener('abort', onAbort)
      settled = true
      resolve({
        remotePort: port,
        close: () => teardown(undefined, true),
        closed: closedPromise
      })
    }

    stopWatchingDrop = watchClientDrop(client, onClientDrop)
    stopTracking = trackSshReverseForward(conn, () =>
      teardown(createSshOperationAbortError(), true)
    )
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) {
      onAbort()
      return
    }
    timeoutTimer = setTimeout(() => {
      teardown(
        new Error(
          `SSH reverse forward to 127.0.0.1:${localPort} timed out after ${CONNECT_TIMEOUT_MS}ms`
        ),
        true
      )
    }, CONNECT_TIMEOUT_MS)
    try {
      client.forwardIn(LOOPBACK_HOST, 0, onForwardIn)
    } catch (error) {
      teardown(error instanceof Error ? error : new Error(String(error)), true)
    }
  })
}
