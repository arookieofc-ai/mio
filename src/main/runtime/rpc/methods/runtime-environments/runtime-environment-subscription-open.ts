import {
  getPreferredPairedRuntimeConnection,
  isReversePeerRuntimeEnvironment
} from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import type { RemoteRuntimeTransportSubscription } from '../../../../../shared/remote-runtime/requests/remote-runtime-subscription-contract'
import { subscribeRemoteRuntimeTransport } from '../../../../../shared/remote-runtime/requests/remote-runtime-subscription-transport'
import type { RuntimeRpcResponse } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeEnvironmentsSubscribeEvent } from '../../../../../shared/rpc-contract/runtime-environments/runtime-environments-params'
import {
  isRuntimeEnvironmentManuallyDisconnected,
  runtimeEnvironmentManualDisconnectReason
} from '../../../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { resolveRequestedWslHost } from '../../../../ipc/runtime-environments/requests/runtime-environment-requested-wsl-host'
import { getProfileUserDataPath } from '../../../../mio-profiles/profile-storage-paths'
import type { RpcContext } from '../../core'
import { reversePeerConnectionRegistry } from '../../full-duplex/reverse-peer-registry'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'

const DEFAULT_SUBSCRIBE_TIMEOUT_MS = 15_000

export async function handleRuntimeEnvironmentSubscribe(
  params: {
    selector: string
    method: string
    params?: unknown
    timeoutMs?: number
    expectedEnvironmentPairingRevision?: number
    expectedEnvironmentRuntimeId?: string
    background?: boolean
    wake?: boolean
    personAsked?: boolean
  },
  ctx: RpcContext,
  emit: (event: RuntimeEnvironmentsSubscribeEvent) => void
): Promise<void> {
  const abortController = new AbortController()
  let upstream: RemoteRuntimeTransportSubscription | null = null
  let unregisterBinary: (() => void) | null = null
  const cleanup = (): void => {
    abortController.abort()
    unregisterBinary?.()
    unregisterBinary = null
    upstream?.close()
    upstream = null
  }
  const frame = ctx.requestId ? `:${ctx.requestId}` : ''
  const stream = bindStructuredAgentSessionStream(
    ctx,
    `runtimeEnvironments.subscribe:${ctx.connectionId ?? 'local'}${frame}`,
    cleanup
  )
  if (stream.isClosed()) {
    cleanup()
    return
  }
  const emitEvent = (event: RuntimeEnvironmentsSubscribeEvent): void => {
    if (!stream.isClosed()) {
      emit(event)
    }
  }
  try {
    const { environment, failure: revisionFailure } = await resolveRequestedWslHost(
      getProfileUserDataPath(),
      params.selector,
      params.method,
      params,
      abortController.signal
    )
    if (stream.isClosed()) {
      return
    }
    if (revisionFailure) {
      emitEvent({
        kind: 'response',
        response: revisionFailure
      })
      emitEvent({ kind: 'close' })
      stream.close()
      return
    }
    if (isRuntimeEnvironmentManuallyDisconnected(environment.id)) {
      emitEvent({
        kind: 'error',
        error: {
          code: 'runtime_manually_disconnected',
          message: runtimeEnvironmentManualDisconnectReason(environment.id)
        }
      })
      emitEvent({ kind: 'close' })
      stream.close()
      return
    }

    const callbacks = {
      onResponse: (response: RuntimeRpcResponse<unknown>) =>
        emitEvent({ kind: 'response', response }),
      onBinary: (bytes: Uint8Array<ArrayBufferLike>) => {
        if (stream.isClosed()) {
          return
        }
        if (ctx.sendBinary) {
          ctx.sendBinary(bytes)
        } else {
          emitEvent({ kind: 'binary', base64: Buffer.from(bytes).toString('base64') })
        }
      },
      onError: (error: { code: string; message: string }) =>
        emitEvent({ kind: 'error', error: { code: error.code, message: error.message } }),
      onClose: () => {
        emitEvent({ kind: 'close' })
        stream.close()
      }
    }
    let opened: RemoteRuntimeTransportSubscription
    if (isReversePeerRuntimeEnvironment(environment)) {
      const session = reversePeerConnectionRegistry.getByEnvironmentId(environment.id)
      if (!session) {
        emitEvent({
          kind: 'error',
          error: {
            code: 'remote_runtime_unavailable',
            message: 'Waiting for peer computer to connect.'
          }
        })
        emitEvent({ kind: 'close' })
        stream.close()
        return
      }
      opened = await session.subscribe(
        params.method,
        params.params,
        params.timeoutMs ?? DEFAULT_SUBSCRIBE_TIMEOUT_MS,
        callbacks,
        abortController.signal
      )
    } else {
      opened = await subscribeRemoteRuntimeTransport(
        getPreferredPairedRuntimeConnection(environment),
        params.method,
        params.params,
        params.timeoutMs ?? DEFAULT_SUBSCRIBE_TIMEOUT_MS,
        callbacks,
        {
          signal: abortController.signal,
          clientCapabilities: ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES,
          idlePassive: params.background
        }
      )
    }
    if (stream.isClosed()) {
      opened.close()
      return
    }
    upstream = opened
    unregisterBinary =
      ctx.registerBinaryMessageHandler?.((bytes) => opened.sendBinary(bytes)) ?? null
    emitEvent({ kind: 'ready' })
  } catch (error) {
    cleanup()
    throw error
  }
}
