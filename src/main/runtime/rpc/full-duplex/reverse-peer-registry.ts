import type { PeerReverseResponseFrame } from '../../../../shared/remote-runtime/full-duplex/peer-full-duplex-protocol'
import { decodePeerMuxBinaryFrame } from '../../../../shared/remote-runtime/full-duplex/peer-mux-binary-frame'
import type { AuthenticatedMobileSocket } from '../mobile/mobile-socket-types'
import { ReversePeerSession, type ReversePeerIdentity } from './reverse-peer-session'

export type ReversePeerSessionChangeEvent = {
  environmentId: string
  userDataPath?: string
  connected: boolean
  session: ReversePeerSession | null
}

type SessionChangeListener = (event: ReversePeerSessionChangeEvent) => void

/**
 * In-process registry mapping persisted reverse-peer environment IDs to their live inbound
 * full-duplex WebSocket sessions (and back by connectionId for fast inbound frame dispatch).
 */
export class ReversePeerConnectionRegistry {
  private readonly byEnvironmentId = new Map<string, ReversePeerSession>()
  private readonly byConnectionId = new Map<string, ReversePeerSession>()
  private readonly listeners = new Set<SessionChangeListener>()

  register(
    identity: ReversePeerIdentity,
    socket: AuthenticatedMobileSocket,
    userDataPath?: string
  ): ReversePeerSession {
    const previousForEnv = this.byEnvironmentId.get(identity.environmentId)
    if (previousForEnv && previousForEnv.connectionId !== socket.connectionId) {
      this.byConnectionId.delete(previousForEnv.connectionId)
      previousForEnv.close('Peer computer reconnected on a newer socket.')
    }
    const previousForConn = this.byConnectionId.get(socket.connectionId)
    if (previousForConn && previousForConn.identity.environmentId !== identity.environmentId) {
      this.byEnvironmentId.delete(previousForConn.identity.environmentId)
      previousForConn.close('Peer session rebound.')
    }
    const session = new ReversePeerSession(identity, socket)
    this.byEnvironmentId.set(identity.environmentId, session)
    this.byConnectionId.set(socket.connectionId, session)
    this.notify({ environmentId: identity.environmentId, userDataPath, connected: true, session })
    return session
  }

  unregisterConnection(connectionId: string, reason = 'Peer computer disconnected.'): boolean {
    const session = this.byConnectionId.get(connectionId)
    if (!session) {
      return false
    }
    this.byConnectionId.delete(connectionId)
    if (this.byEnvironmentId.get(session.identity.environmentId) === session) {
      this.byEnvironmentId.delete(session.identity.environmentId)
      session.close(reason)
      this.notify({
        environmentId: session.identity.environmentId,
        connected: false,
        session: null
      })
    } else {
      session.close(reason)
    }
    return true
  }

  unregisterEnvironment(environmentId: string, reason = 'Peer access removed.'): boolean {
    const session = this.byEnvironmentId.get(environmentId)
    if (!session) {
      return false
    }
    this.byEnvironmentId.delete(environmentId)
    if (this.byConnectionId.get(session.connectionId) === session) {
      this.byConnectionId.delete(session.connectionId)
    }
    session.close(reason)
    this.notify({ environmentId, connected: false, session: null })
    return true
  }

  getByEnvironmentId(environmentId: string): ReversePeerSession | null {
    const session = this.byEnvironmentId.get(environmentId)
    return session?.isReady ? session : null
  }

  getByConnectionId(connectionId: string): ReversePeerSession | null {
    return this.byConnectionId.get(connectionId) ?? null
  }

  handleReverseResponse(
    connectionId: string | undefined,
    frame: PeerReverseResponseFrame<unknown>
  ): boolean {
    if (!connectionId) {
      return false
    }
    const session = this.byConnectionId.get(connectionId)
    return session ? session.handleResponse(frame) : false
  }

  handleReverseBinary(
    connectionId: string | undefined,
    bytes: Uint8Array<ArrayBufferLike>
  ): boolean {
    if (!connectionId) {
      return false
    }
    const session = this.byConnectionId.get(connectionId)
    if (!session) {
      return false
    }
    const decoded = decodePeerMuxBinaryFrame(bytes)
    if (!decoded) {
      return false
    }
    return session.handleBinary(decoded.channelId, decoded.payload)
  }

  onSessionChanged(listener: SessionChangeListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  clear(): void {
    for (const session of Array.from(this.byEnvironmentId.values())) {
      session.close('Runtime server stopped.')
    }
    this.byEnvironmentId.clear()
    this.byConnectionId.clear()
  }

  private notify(event: ReversePeerSessionChangeEvent): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(event)
      } catch (error) {
        console.warn('[reverse-peer] session change listener failed', error)
      }
    }
  }
}

export const reversePeerConnectionRegistry = new ReversePeerConnectionRegistry()
