import { randomUUID } from 'node:crypto'
import { throwIfSignalAborted } from '../../../../shared/concurrency/abort-signal-reason'
import {
  buildReversePeerRequestFrame,
  type PeerReverseResponseFrame
} from '../../../../shared/remote-runtime/full-duplex/peer-full-duplex-protocol'
import {
  encodePeerMuxBinaryFrame,
  MAX_PEER_MUX_CHANNEL_ID
} from '../../../../shared/remote-runtime/full-duplex/peer-mux-binary-frame'
import { RemoteRuntimeClientError } from '../../../../shared/remote-runtime/remote-runtime-client-error'
import { isRemoteRuntimeBinaryFrameWithinLimit } from '../../../../shared/remote-runtime/remote-runtime-memory-limits'
import type {
  RemoteRuntimeTransportSubscription,
  RemoteRuntimeTransportSubscriptionCallbacks
} from '../../../../shared/remote-runtime/requests/remote-runtime-subscription-contract'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'

type ActiveReverseSubscription = {
  requestId: string
  muxChannel: number
  callbacks: RemoteRuntimeTransportSubscriptionCallbacks<unknown>
  closed: boolean
  cleanupAbort?: () => void
}

function isEndStreamResponse(response: RuntimeRpcResponse<unknown>): boolean {
  return (
    response.ok &&
    typeof response.result === 'object' &&
    response.result !== null &&
    'type' in response.result &&
    response.result.type === 'end'
  )
}

export class ReversePeerSubscriptionTable {
  private nextMuxChannel = 1
  private readonly subscriptions = new Map<string, ActiveReverseSubscription>()
  private readonly muxChannels = new Map<number, ActiveReverseSubscription>()

  get count(): number {
    return this.subscriptions.size
  }

  open<TResult>(args: {
    method: string
    params: unknown
    timeoutMs: number
    callbacks: RemoteRuntimeTransportSubscriptionCallbacks<TResult>
    signal?: AbortSignal
    isReady: () => boolean
    sendJson: (payload: unknown, method: string) => boolean
    sendAbort: (requestId: string) => void
    sendBinaryRaw: (bytes: Uint8Array<ArrayBufferLike>) => boolean
    sendSubRequest: <TSubResult>(
      method: string,
      params: unknown,
      timeoutMs: number
    ) => Promise<RuntimeRpcResponse<TSubResult>>
  }): Promise<RemoteRuntimeTransportSubscription> {
    throwIfSignalAborted(args.signal)
    if (!args.isReady()) {
      return Promise.reject(
        new RemoteRuntimeClientError(
          'remote_runtime_unavailable',
          'Peer computer is not currently connected.'
        )
      )
    }
    const muxChannel = this.allocateMuxChannel()
    const requestId = `rev-sub-${randomUUID()}`
    const entry: ActiveReverseSubscription = {
      requestId,
      muxChannel,
      callbacks: {
        onResponse: (response) => {
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: caller-owned TResult matches the wire payload for this subscription method
          args.callbacks.onResponse(response as RuntimeRpcResponse<TResult>)
        },
        onBinary: args.callbacks.onBinary,
        onError: args.callbacks.onError,
        onClose: args.callbacks.onClose
      },
      closed: false
    }
    const close = (): void => {
      if (entry.closed) {
        return
      }
      entry.closed = true
      entry.cleanupAbort?.()
      this.subscriptions.delete(requestId)
      this.muxChannels.delete(muxChannel)
      args.sendAbort(requestId)
    }
    if (args.signal) {
      const onAbort = (): void => close()
      args.signal.addEventListener('abort', onAbort, { once: true })
      entry.cleanupAbort = () => args.signal!.removeEventListener('abort', onAbort)
    }
    this.subscriptions.set(requestId, entry)
    this.muxChannels.set(muxChannel, entry)
    if (
      !args.sendJson(
        buildReversePeerRequestFrame({
          id: requestId,
          method: args.method,
          params: args.params,
          muxChannel
        }),
        args.method
      )
    ) {
      entry.closed = true
      entry.cleanupAbort?.()
      this.subscriptions.delete(requestId)
      this.muxChannels.delete(muxChannel)
      return Promise.reject(
        new RemoteRuntimeClientError(
          'remote_runtime_unavailable',
          'Failed to open subscription on peer computer.'
        )
      )
    }
    return Promise.resolve({
      requestId,
      close,
      sendBinary: (bytes) =>
        !entry.closed &&
        args.isReady() &&
        isRemoteRuntimeBinaryFrameWithinLimit(bytes) &&
        args.sendBinaryRaw(encodePeerMuxBinaryFrame(muxChannel, bytes)),
      sendRequest: (subMethod, subParams, subTimeoutMs = args.timeoutMs) =>
        args.sendSubRequest(subMethod, subParams, subTimeoutMs)
    })
  }

  handleResponse(frame: PeerReverseResponseFrame<unknown>): boolean {
    const { _peerDir: _dir, _muxChannel: _mux, ...response } = frame
    const subscription = this.subscriptions.get(response.id)
    if (!subscription || subscription.closed) {
      return false
    }
    try {
      subscription.callbacks.onResponse(response)
    } catch (error) {
      console.warn('[reverse-peer] subscription response handler failed', error)
    }
    if (!response.ok || isEndStreamResponse(response)) {
      subscription.closed = true
      subscription.cleanupAbort?.()
      this.subscriptions.delete(response.id)
      this.muxChannels.delete(subscription.muxChannel)
      try {
        subscription.callbacks.onClose?.()
      } catch (error) {
        console.warn('[reverse-peer] subscription close handler failed', error)
      }
    }
    return true
  }

  handleBinary(channelId: number, payload: Uint8Array): boolean {
    const subscription = this.muxChannels.get(channelId)
    if (!subscription || subscription.closed) {
      return false
    }
    try {
      subscription.callbacks.onBinary?.(payload)
    } catch (error) {
      console.warn('[reverse-peer] subscription binary handler failed', error)
    }
    return true
  }

  closeAll(error: RemoteRuntimeClientError): void {
    for (const subscription of Array.from(this.subscriptions.values())) {
      if (subscription.closed) {
        continue
      }
      subscription.closed = true
      subscription.cleanupAbort?.()
      try {
        subscription.callbacks.onError(error)
      } catch {}
      try {
        subscription.callbacks.onClose?.()
      } catch {}
    }
    this.subscriptions.clear()
    this.muxChannels.clear()
  }

  private allocateMuxChannel(): number {
    for (let attempts = 0; attempts < 1024; attempts++) {
      const candidate = this.nextMuxChannel
      this.nextMuxChannel = candidate >= MAX_PEER_MUX_CHANNEL_ID ? 1 : candidate + 1
      if (!this.muxChannels.has(candidate)) {
        return candidate
      }
    }
    throw new Error('Exhausted peer mux channels')
  }
}
