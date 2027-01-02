import { createServer, type Server, type Socket } from 'node:net'
import type { SshConnection } from '../connection/ssh-connection'
import {
  closeForwardChannelQuietly,
  portForwardEntry,
  type PortForwardStartOptions,
  type SshPortForwardProvider,
  type StartedPortForward
} from './ssh-port-forward-provider'

export class Ssh2PortForwardProvider implements SshPortForwardProvider {
  canHandle(conn: SshConnection): boolean {
    return conn.getClient() !== null
  }

  async start(conn: SshConnection, options: PortForwardStartOptions): Promise<StartedPortForward> {
    const client = conn.getClient()
    if (!client) {
      throw new Error('SSH connection is not established')
    }

    const listener = new PortForwardListener(options, (socket) => {
      // Dropped SSH transports can throw synchronously; contain failure before it kills main.
      try {
        client.forwardOut(
          options.localHost,
          options.localPort,
          options.remoteHost,
          options.remotePort,
          (err, channel) => {
            if (err) {
              socket.destroy()
              return
            }
            if (listener.closed || socket.destroyed) {
              closeForwardChannelQuietly(channel)
              socket.destroy()
              return
            }
            socket.pipe(channel).pipe(socket)
            channel.on('close', () => socket.destroy())
            channel.on('error', () => socket.destroy())
            socket.on('close', () => channel.close())
          }
        )
      } catch {
        socket.destroy()
      }
    })

    await listener.listen()
    return {
      ...listener.started(),
      // Reconnect replaces client identity; this forward belongs to its original client.
      isLive: (current) => !listener.closed && current.getClient() === client
    }
  }
}

export class PortForwardListener {
  private readonly sockets = new Set<Socket>()
  private readonly server: Server
  closed = false

  constructor(
    private readonly options: PortForwardStartOptions,
    accept: (socket: Socket) => void
  ) {
    // Keystroke echo must not wait behind an unacknowledged packet; half-open keeps responses flowing after client shutdown.
    this.server = createServer({ noDelay: true, allowHalfOpen: true }, (socket) => {
      this.sockets.add(socket)
      socket.on('close', () => this.sockets.delete(socket))
      socket.on('error', () => socket.destroy())
      accept(socket)
    })
  }

  listen(): Promise<void> {
    return listenForPortForward(this.server, this.options.localHost, this.options.localPort)
  }

  started(beforeClose?: () => void): StartedPortForward {
    // Port 0 asks the OS to choose; callers must dial the actual bound port.
    const address = this.server.address()
    const localPort = typeof address === 'object' && address ? address.port : this.options.localPort
    const entry = portForwardEntry(this.options, localPort)
    const close = (): Promise<void> => {
      if (this.closed) {
        return Promise.resolve()
      }
      this.closed = true
      beforeClose?.()
      for (const socket of this.sockets) {
        socket.destroy()
      }
      return new Promise((resolve) => this.server.close(() => resolve()))
    }
    return { entry, close, dispose: () => void close() }
  }
}

export function listenForPortForward(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error): void => {
      server.removeListener('listening', onListening)
      reject(new Error(`Failed to listen on ${host}:${port}: ${err.message}`))
    }
    const onListening = (): void => {
      server.removeListener('error', onError)
      // An accept-time error (EMFILE) on a server with no listener would crash the main process.
      server.on('error', (error) => {
        console.warn(`[ssh] Port forward listener on ${host}:${port} failed: ${error.message}`)
      })
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
}
