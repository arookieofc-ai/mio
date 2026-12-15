import type {
  AcceptConnection,
  Client as SshClient,
  ClientChannel,
  RejectConnection,
  TcpConnectionDetails
} from 'ssh2'

export type IncomingForwardHandler = (
  details: TcpConnectionDetails,
  accept: AcceptConnection<ClientChannel>,
  reject: RejectConnection
) => void

type ClientForwardDispatcher = {
  handlers: Map<number, IncomingForwardHandler>
  dropListeners: Set<() => void>
  onTcpConnection: IncomingForwardHandler
  onDrop: () => void
  attached: boolean
}

const dispatchers = new WeakMap<SshClient, ClientForwardDispatcher>()

function detachDispatcher(client: SshClient, dispatcher: ClientForwardDispatcher): void {
  if (!dispatcher.attached) {
    return
  }
  dispatcher.attached = false
  client.off('tcp connection', dispatcher.onTcpConnection)
  client.off('end', dispatcher.onDrop)
  client.off('close', dispatcher.onDrop)
  client.off('error', dispatcher.onDrop)
  if (dispatchers.get(client) === dispatcher) {
    dispatchers.delete(client)
  }
}

function releaseDispatcherIfUnused(client: SshClient, dispatcher: ClientForwardDispatcher): void {
  if (
    dispatcher.attached &&
    dispatcher.handlers.size === 0 &&
    dispatcher.dropListeners.size === 0
  ) {
    detachDispatcher(client, dispatcher)
  }
}

function getDispatcher(client: SshClient): ClientForwardDispatcher {
  const existing = dispatchers.get(client)
  if (existing) {
    return existing
  }
  const dispatcher: ClientForwardDispatcher = {
    handlers: new Map(),
    dropListeners: new Set(),
    onTcpConnection(details, accept, reject) {
      dispatcher.handlers.get(details.destPort)?.(details, accept, reject)
    },
    onDrop() {
      const listeners = [...dispatcher.dropListeners]
      detachDispatcher(client, dispatcher)
      dispatcher.handlers.clear()
      dispatcher.dropListeners.clear()
      for (const listener of listeners) {
        listener()
      }
    },
    attached: true
  }
  dispatchers.set(client, dispatcher)
  client.on('tcp connection', dispatcher.onTcpConnection)
  client.on('end', dispatcher.onDrop)
  client.on('close', dispatcher.onDrop)
  client.on('error', dispatcher.onDrop)
  return dispatcher
}

export function watchClientDrop(client: SshClient, listener: () => void): () => void {
  const dispatcher = getDispatcher(client)
  dispatcher.dropListeners.add(listener)
  return () => {
    dispatcher.dropListeners.delete(listener)
    releaseDispatcherIfUnused(client, dispatcher)
  }
}

export function registerIncomingForward(
  client: SshClient,
  remotePort: number,
  handler: IncomingForwardHandler
): () => void {
  const dispatcher = getDispatcher(client)
  dispatcher.handlers.set(remotePort, handler)
  return () => {
    if (dispatcher.handlers.get(remotePort) === handler) {
      dispatcher.handlers.delete(remotePort)
    }
    releaseDispatcherIfUnused(client, dispatcher)
  }
}
