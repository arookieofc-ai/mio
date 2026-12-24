import { randomUUID } from 'node:crypto'
import { abortSignalReason } from '../../../../shared/concurrency/abort-signal-reason'
import {
  buildReversePeerAbortFrame,
  buildReversePeerRequestFrame,
  type PeerReverseResponseFrame
} from '../../../../shared/remote-runtime/full-duplex/peer-full-duplex-protocol'
import { RemoteRuntimeClientError } from '../../../../shared/remote-runtime/remote-runtime-client-error'
import type {
  RemoteRuntimeTransportSubscription,
  RemoteRuntimeTransportSubscriptionCallbacks
} from '../../../../shared/remote-runtime/requests/remote-runtime-subscription-contract'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { AuthenticatedMobileSocket } from '../mobile/mobile-socket-types'
import { ReversePeerSubscriptionTable } from './reverse-peer-subscriptions'

type PendingReverseRequest = {
  resolve: (response: RuntimeRpcResponse<unknown>) => void
  reject: (error: Error) => void
  cleanup: () => void
}

export type ReversePeerIdentity = {
  environmentId: string
  deviceId: string
  clientInstanceId: string
  machineName: string
  runtimeId: string
  peerPublicKeyB64?: string
  capabilities: readonly string[]
}

/**
 * Owns server-initiated reverse RPC requests and channel-multiplexed streaming subscriptions
 * over an authenticated inbound E2EE WebSocket from a bidirectional peer.
 */
export class ReversePeerSession {
  readonly connectedAt = Date.now()
  private closed = false
  private lastAnsweredAt: number | null = Date.now()
  private readonly pendingRequests = new Map<string, PendingReverseRequest>()
  private readonly subscriptions = new ReversePeerSubscriptionTable()

  constructor(
    readonly identity: ReversePeerIdentity,
    readonly socket: AuthenticatedMobileSocket
  ) {}

  get connectionId(): string {
    return this.socket.connectionId
  }

  get isReady(): boolean {
    return !this.closed && this.socket.ws.readyState === 1 && Boolean(this.socket.sendText)
  }

  get pendingRequestCount(): number {
    return this.pendingRequests.size
  }

  get subscriptionCount(): number {
    return this.subscriptions.count
  }

  get answeredAt(): number | null {
    return this.lastAnsweredAt
  }

  request<TResult>(
    method: string,
    params: unknown,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<RuntimeRpcResponse<TResult>> {
    if (signal?.aborted) {
      return Promise.reject(abortSignalReason(signal))
    }
    if (!this.isReady) {
      return Promise.reject(
        new RemoteRuntimeClientError(
          'remote_runtime_unavailable',
          'Peer computer is not currently connected.'
        )
      )
    }
    const requestId = `rev-${randomUUID()}`
    const frame = buildReversePeerRequestFrame({ id: requestId, method, params })
    return new Promise<RuntimeRpcResponse<TResult>>((resolve, reject) => {
      const cleanup = (): void => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        this.pendingRequests.delete(requestId)
      }
      const onAbort = (): void => {
        cleanup()
        this.sendAbort(requestId)
        reject(abortSignalReason(signal!))
      }
      const timer = setTimeout(() => {
        cleanup()
        this.sendAbort(requestId)
        reject(
          new RemoteRuntimeClientError(
            'runtime_timeout',
            `Timed out waiting for peer computer to answer ${method}.`
          )
        )
      }, timeoutMs)
      signal?.addEventListener('abort', onAbort, { once: true })

      this.pendingRequests.set(requestId, {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: caller-owned TResult matches the RPC method response for requestId
        resolve: (response) => resolve(response as RuntimeRpcResponse<TResult>),
        reject,
        cleanup
      })
      if (!this.sendJson(frame, method)) {
        cleanup()
        reject(
          new RemoteRuntimeClientError(
            'remote_runtime_unavailable',
            'Failed to send request to peer computer.'
          )
        )
      }
    })
  }

  subscribe<TResult>(
    method: string,
    params: unknown,
    timeoutMs: number,
    callbacks: RemoteRuntimeTransportSubscriptionCallbacks<TResult>,
    signal?: AbortSignal
  ): Promise<RemoteRuntimeTransportSubscription> {
    return this.subscriptions.open({
      method,
      params,
      timeoutMs,
      callbacks,
      signal,
      isReady: () => this.isReady,
      sendJson: (payload, label) => this.sendJson(payload, label),
      sendAbort: (id) => this.sendAbort(id),
      sendBinaryRaw: (bytes) =>
        Boolean(this.socket.sendBinary && this.socket.sendBinary(bytes) !== false),
      sendSubRequest: (subMethod, subParams, subTimeoutMs) =>
        this.request(subMethod, subParams, subTimeoutMs)
    })
  }

  handleResponse(frame: PeerReverseResponseFrame<unknown>): boolean {
    this.lastAnsweredAt = Date.now()
    const { _peerDir: _dir, _muxChannel: _mux, ...response } = frame
    const pending = this.pendingRequests.get(response.id)
    if (pending) {
      pending.cleanup()
      pending.resolve(response)
      return true
    }
    return this.subscriptions.handleResponse(frame)
  }

  handleBinary(channelId: number, payload: Uint8Array): boolean {
    this.lastAnsweredAt = Date.now()
    return this.subscriptions.handleBinary(channelId, payload)
  }

  close(reason = 'Peer computer disconnected.'): void {
    if (this.closed) {
      return
    }
    this.closed = true
    const error = new RemoteRuntimeClientError('remote_runtime_unavailable', reason)
    for (const pending of Array.from(this.pendingRequests.values())) {
      pending.cleanup()
      pending.reject(error)
    }
    this.pendingRequests.clear()
    this.subscriptions.closeAll(error)
  }

  private sendJson(payload: unknown, method: string): boolean {
    if (!this.socket.sendText) {
      return false
    }
    try {
      return this.socket.sendText(JSON.stringify(payload), method)
    } catch {
      return false
    }
  }

  private sendAbort(requestId: string): void {
    if (!this.closed && this.socket.ws.readyState === 1) {
      this.sendJson(buildReversePeerAbortFrame(requestId), 'peer.reverse.abort')
    }
  }
}
