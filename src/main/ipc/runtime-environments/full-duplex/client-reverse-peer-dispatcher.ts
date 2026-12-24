import {
  buildReversePeerResponseFrame,
  isReversePeerAbortFrame,
  isReversePeerRequestFrame,
  type PeerReverseRequestFrame
} from '../../../../shared/remote-runtime/full-duplex/peer-full-duplex-protocol'
import {
  decodePeerMuxBinaryFrame,
  encodePeerMuxBinaryFrame
} from '../../../../shared/remote-runtime/full-duplex/peer-mux-binary-frame'
import type { MioRuntimeService } from '../../../runtime/mio-runtime'
import type { RpcDispatcher } from '../../../runtime/rpc/dispatcher'
import type { RpcRequest } from '../../../runtime/rpc/core'
import { RuntimeBinaryMessageRouter } from '../../../runtime/rpc/server/runtime-binary-message-router'
import { errorResponse } from '../../../runtime/rpc/responses/rpc-response'
import { injectDeviceScope } from '../../../runtime/rpc/server/runtime-rpc-device-scope-stamp'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'

export type LocalReversePeerHost = {
  dispatcher: RpcDispatcher
  runtime: MioRuntimeService
  userDataPath: string
  readMachineName: () => string
  getPublicKeyB64: () => string | null
}

let localReversePeerHost: LocalReversePeerHost | null = null

export function setLocalReversePeerHost(host: LocalReversePeerHost | null): void {
  localReversePeerHost = host
}

export function getLocalReversePeerHost(): LocalReversePeerHost | null {
  return localReversePeerHost
}

type ActiveReverseDispatch = {
  abortController: AbortController
  connectionId: string
  muxChannel?: number
}

type ReverseChannelRouter = {
  connectionId: string
  router: RuntimeBinaryMessageRouter
}

export type ClientReversePeerControllerOptions = {
  environmentId: string
  isReverseAllowed: () => boolean | Promise<boolean>
  sendPayload: (payload: unknown) => boolean
  sendBinary: (bytes: Uint8Array<ArrayBufferLike>) => boolean
}

/**
 * Dispatches server-initiated reverse RPC requests and channel-multiplexed binary streams
 * arriving on an outbound RemoteRuntimeSharedControlConnection against this host's local RpcDispatcher.
 */
export class ClientReversePeerController {
  private readonly activeDispatches = new Map<string, ActiveReverseDispatch>()
  private readonly channelRouters = new Map<number, ReverseChannelRouter>()

  constructor(private readonly options: ClientReversePeerControllerOptions) {}

  handleReverseText(frame: Record<string, unknown>): void {
    if (isReversePeerAbortFrame(frame)) {
      this.abortRequest(frame.id)
      return
    }
    if (!isReversePeerRequestFrame(frame)) {
      return
    }
    void this.dispatchRequest(frame)
  }

  handleReverseBinary(bytes: Uint8Array<ArrayBufferLike>): void {
    const decoded = decodePeerMuxBinaryFrame(bytes)
    if (!decoded) {
      return
    }
    const target = this.channelRouters.get(decoded.channelId)
    if (!target) {
      return
    }
    target.router.dispatch(target.connectionId, decoded.payload)
  }

  abortRequest(requestId: string): void {
    const active = this.activeDispatches.get(requestId)
    if (!active) {
      return
    }
    this.activeDispatches.delete(requestId)
    active.abortController.abort()
    this.cleanupDispatch(active)
  }

  abortAll(): void {
    const entries = Array.from(this.activeDispatches.values())
    this.activeDispatches.clear()
    for (const active of entries) {
      active.abortController.abort()
      this.cleanupDispatch(active)
    }
    this.channelRouters.clear()
  }

  private cleanupDispatch(active: ActiveReverseDispatch): void {
    if (active.muxChannel !== undefined) {
      const existing = this.channelRouters.get(active.muxChannel)
      if (existing?.connectionId === active.connectionId) {
        existing.router.deleteConnection(active.connectionId)
        this.channelRouters.delete(active.muxChannel)
      }
    }
    localReversePeerHost?.runtime.cleanupSubscriptionsForConnection(active.connectionId)
    void localReversePeerHost?.runtime.stagedFileSaves?.abortConnection(active.connectionId)
  }

  private async dispatchRequest(frame: PeerReverseRequestFrame): Promise<void> {
    const muxChannel = frame._muxChannel
    const host = localReversePeerHost
    const runtimeId = host?.runtime.getRuntimeId() ?? null

    let allowed = false
    try {
      allowed = await this.options.isReverseAllowed()
    } catch {
      allowed = false
    }
    if (!allowed) {
      this.options.sendPayload(
        buildReversePeerResponseFrame(
          errorResponse(
            frame.id,
            { runtimeId: runtimeId ?? 'unknown' },
            'unauthorized',
            'Reverse peer access is not enabled on this computer.'
          ),
          muxChannel
        )
      )
      return
    }

    if (!host) {
      this.options.sendPayload(
        buildReversePeerResponseFrame(
          errorResponse(
            frame.id,
            { runtimeId: 'unknown' },
            'remote_runtime_unavailable',
            'Local Mio runtime dispatcher is not ready for reverse peer requests.'
          ),
          muxChannel
        )
      )
      return
    }

    const abortController = new AbortController()
    const connectionId =
      muxChannel !== undefined
        ? `reverse-peer:${this.options.environmentId}:ch:${muxChannel}`
        : `reverse-peer:${this.options.environmentId}:req:${frame.id}`
    const active: ActiveReverseDispatch = { abortController, connectionId, muxChannel }
    this.activeDispatches.set(frame.id, active)

    let channelRouter: RuntimeBinaryMessageRouter | null = null
    if (muxChannel !== undefined) {
      channelRouter = new RuntimeBinaryMessageRouter()
      this.channelRouters.set(muxChannel, { connectionId, router: channelRouter })
    }

    const rpcRequest: RpcRequest = {
      id: frame.id,
      authToken: '',
      method: frame.method,
      ...(frame.params !== undefined ? { params: frame.params } : {})
    }

    try {
      await host.dispatcher.dispatchStreamingObjects(
        rpcRequest,
        (response) => {
          if (abortController.signal.aborted) {
            return
          }
          // Stamp runtime scope on status.get replies, mirroring WebSocket server replies.
          const finalResponse =
            frame.method === 'status.get'
              ? (JSON.parse(
                  injectDeviceScope(JSON.stringify(response), 'runtime')
                ) as typeof response)
              : response
          this.options.sendPayload(buildReversePeerResponseFrame(finalResponse, muxChannel))
        },
        {
          connectionId,
          clientId: `reverse-peer:${this.options.environmentId}`,
          pairedDeviceId: this.options.environmentId,
          clientKind: 'runtime',
          callerScope: { kind: 'runtime-paired', grants: [] },
          clientCapabilities: ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES,
          signal: abortController.signal,
          connectionSignal: abortController.signal,
          ...(muxChannel !== undefined && channelRouter
            ? {
                sendBinary: (bytes) => {
                  if (abortController.signal.aborted) {
                    return false
                  }
                  const wrapped = encodePeerMuxBinaryFrame(muxChannel, bytes)
                  return this.options.sendBinary(wrapped)
                },
                registerBinaryStreamHandler: (streamId, handler) =>
                  channelRouter!.registerTerminalStream(connectionId, streamId, handler),
                registerBinaryMessageHandler: (handler) =>
                  channelRouter!.registerRawMessage(connectionId, handler)
              }
            : {})
        }
      )
    } catch (error) {
      if (!abortController.signal.aborted) {
        const message = error instanceof Error ? error.message : String(error)
        this.options.sendPayload(
          buildReversePeerResponseFrame(
            errorResponse(
              frame.id,
              { runtimeId: host.runtime.getRuntimeId() },
              'internal_error',
              message
            ),
            muxChannel
          )
        )
      }
    } finally {
      if (this.activeDispatches.get(frame.id) === active) {
        this.activeDispatches.delete(frame.id)
        this.cleanupDispatch(active)
      }
    }
  }
}
