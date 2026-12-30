import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { translate } from '@/i18n/i18n'
import { decodeBase64Bytes } from '../../../../../shared/text/base64-bytes'
import type {
  PublicKnownRuntimeEnvironment,
  RuntimeEnvironmentRemoval
} from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { RuntimeHostStatusSnapshot } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import type { VerifyAndAddRuntimeEnvironmentResult } from '../../../../../shared/remote-runtime/pairing/remote-pairing-verification'
import type { RuntimeRpcResponse } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeStatus } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeEnvironmentsSubscribeEvent } from '../../../../../shared/rpc-contract/runtime-environments/runtime-environments-params'
import { isRecord } from '../../../../../shared/validation/is-record'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import {
  getClientForEnvironment,
  requireActiveEnvironment,
  webRuntimeState
} from '../../runtime/client/web-runtime-session'
import {
  getTauriRuntimeEnvironmentId,
  isTauriLocalRuntimeEnvironmentId
} from '../../tauri-runtime-startup'
import { webSshEventFanout } from '../host-capabilities/web-ssh-events'
import { createTauriWslHostsApi } from '../wsl/tauri-wsl-hosts-api'
import {
  createWebRuntimeSubscriptionApiControl,
  type WebRuntimeSubscriptionRegistration
} from './web-runtime-crew-subscription'

type LocalRuntimeEnvironmentDelegation = Pick<
  PreloadApi['runtimeEnvironments'],
  'resolve' | 'connect' | 'getStatus' | 'call' | 'subscribe'
>

function isLocalTauriRuntimeSelector(selector: string): boolean {
  const trimmed = selector.trim()
  if (trimmed === 'active') {
    return true
  }
  const nativeId = getTauriRuntimeEnvironmentId()
  if (nativeId && trimmed === nativeId) {
    return true
  }
  return Boolean(
    webRuntimeState.activeEnvironment && trimmed === webRuntimeState.activeEnvironment.id
  )
}

function isSubscribeEvent(value: unknown): value is RuntimeEnvironmentsSubscribeEvent {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    return false
  }
  return (
    value.kind === 'ready' ||
    value.kind === 'response' ||
    value.kind === 'binary' ||
    value.kind === 'error' ||
    value.kind === 'close'
  )
}

const REMOTE_ENVIRONMENT_CALL_TIMEOUT_MS = 30_000
const REMOTE_PAIRING_TIMEOUT_MS = 30_000

/** Routes Tauri multi-host management to local miod while keeping local-proxy transport internal. */
export function createTauriRuntimeEnvironmentsApi(
  localTransport: LocalRuntimeEnvironmentDelegation,
  pendingSubscriptions: Map<string, WebRuntimeSubscriptionRegistration>
): PreloadApi['runtimeEnvironments'] {
  const wslHosts = createTauriWslHostsApi()
  return {
    // Absent where no local Windows miod exists; consumers check for it.
    ...(wslHosts ? { wslHosts } : {}),
    onStatusChanged: (callback) =>
      webSshEventFanout.onRuntimeEnvironmentStatusChanged((snapshot) => {
        if (!isTauriLocalRuntimeEnvironmentId(snapshot.environmentId)) {
          callback(snapshot)
        }
      }),
    getStatusSnapshots: async () => {
      const { snapshots } = await callRuntimeResult<{ snapshots: RuntimeHostStatusSnapshot[] }>(
        'runtimeEnvironments.getStatusSnapshots'
      )
      return snapshots.filter(
        (snapshot) => !isTauriLocalRuntimeEnvironmentId(snapshot.environmentId)
      )
    },
    list: async () => {
      const { environments } = await callRuntimeResult<{
        environments: PublicKnownRuntimeEnvironment[]
      }>('runtimeEnvironments.list')
      return environments.filter((environment) => !isTauriLocalRuntimeEnvironmentId(environment.id))
    },
    addFromPairingCode: async ({ name, pairingCode }) =>
      callRuntimeResult<{ environment: PublicKnownRuntimeEnvironment }>(
        'runtimeEnvironments.addFromPairingCode',
        { name, pairingCode }
      ),
    verifyAndAddFromPairingCode: async ({ name, pairingCode, allowLoopback, allowReversePeer }) =>
      callRuntimeResult<VerifyAndAddRuntimeEnvironmentResult>(
        'runtimeEnvironments.verifyAndAddFromPairingCode',
        {
          name,
          pairingCode,
          ...(allowLoopback !== undefined ? { allowLoopback } : {}),
          ...(allowReversePeer !== undefined ? { allowReversePeer } : {})
        },
        REMOTE_PAIRING_TIMEOUT_MS
      ),
    setReverseAccess: async ({ selector, allowReversePeer }) =>
      callRuntimeResult<{ environment: PublicKnownRuntimeEnvironment }>(
        'runtimeEnvironments.setReverseAccess',
        { selector, allowReversePeer }
      ),
    repairFromPairingCode: async ({ selector, pairingCode }) => {
      if (isLocalTauriRuntimeSelector(selector)) {
        return {
          ok: false,
          kind: 'access-link-invalid',
          message: translate(
            'auto.web.webPreloadApi.remotePairingRepairUnavailable',
            'Re-pairing is not available in the browser. Pair this browser with the server again.'
          )
        }
      }
      return callRuntimeResult<VerifyAndAddRuntimeEnvironmentResult>(
        'runtimeEnvironments.repairFromPairingCode',
        { selector, pairingCode },
        REMOTE_PAIRING_TIMEOUT_MS
      )
    },
    resolve: async ({ selector }) => {
      if (isLocalTauriRuntimeSelector(selector)) {
        return localTransport.resolve({ selector })
      }
      const { environment } = await callRuntimeResult<{
        environment: PublicKnownRuntimeEnvironment
      }>('runtimeEnvironments.resolve', { selector })
      return environment
    },
    remove: async ({ selector }) => {
      if (isLocalTauriRuntimeSelector(selector)) {
        throw new Error('Cannot remove the local Mio desktop runtime.')
      }
      return callRuntimeResult<RuntimeEnvironmentRemoval>('runtimeEnvironments.remove', {
        selector
      })
    },
    disconnect: async ({ selector }) => {
      if (isLocalTauriRuntimeSelector(selector)) {
        throw new Error('Cannot disconnect the local Mio desktop runtime.')
      }
      return callRuntimeResult<{ disconnected: PublicKnownRuntimeEnvironment }>(
        'runtimeEnvironments.disconnect',
        { selector }
      )
    },
    connect: async ({ selector, timeoutMs }) => {
      if (isLocalTauriRuntimeSelector(selector)) {
        return localTransport.connect({ selector, timeoutMs })
      }
      return callRuntimeResult<RuntimeRpcResponse<RuntimeStatus>>(
        'runtimeEnvironments.connect',
        { selector, ...(timeoutMs !== undefined ? { timeoutMs } : {}) },
        Math.max(
          timeoutMs ?? REMOTE_ENVIRONMENT_CALL_TIMEOUT_MS,
          REMOTE_ENVIRONMENT_CALL_TIMEOUT_MS
        )
      )
    },
    getStatus: async (args) => {
      if (isLocalTauriRuntimeSelector(args.selector)) {
        return localTransport.getStatus(args)
      }
      return callRuntimeResult<RuntimeRpcResponse<RuntimeStatus>>(
        'runtimeEnvironments.getStatus',
        args,
        Math.max(
          args.timeoutMs ?? REMOTE_ENVIRONMENT_CALL_TIMEOUT_MS,
          REMOTE_ENVIRONMENT_CALL_TIMEOUT_MS
        )
      )
    },
    prepareBrowserClientHostPlacement: async () => ({ kind: 'server' }),
    retryConnectionsNow: async () => {
      await callRuntimeResult('runtimeEnvironments.retryConnectionsNow')
    },
    call: async (args) => {
      if (isLocalTauriRuntimeSelector(args.selector)) {
        return localTransport.call(args)
      }
      const replyTimeoutMs = args.responseTimeoutMs ?? args.timeoutMs ?? 15_000
      const outerTimeoutMs = Math.max(replyTimeoutMs + 5_000, REMOTE_ENVIRONMENT_CALL_TIMEOUT_MS)
      return callRuntimeResult<RuntimeRpcResponse<unknown>>(
        'runtimeEnvironments.call',
        args,
        // A long reply must not stretch the local connect wait.
        args.responseTimeoutMs === undefined ? outerTimeoutMs : (args.timeoutMs ?? 15_000),
        args.responseTimeoutMs === undefined ? undefined : outerTimeoutMs
      )
    },
    ...createWebRuntimeSubscriptionApiControl(pendingSubscriptions),
    subscribe: async (args, callbacks) => {
      if (isLocalTauriRuntimeSelector(args.selector)) {
        return localTransport.subscribe(args, callbacks)
      }
      const subscriptionId = args.subscriptionId
      const registration: WebRuntimeSubscriptionRegistration = { controller: new AbortController() }
      if (subscriptionId) {
        pendingSubscriptions.set(subscriptionId, registration)
      }
      let closed = false
      const notifyClose = (): void => {
        if (closed) {
          return
        }
        closed = true
        if (subscriptionId && pendingSubscriptions.get(subscriptionId) === registration) {
          pendingSubscriptions.delete(subscriptionId)
        }
        callbacks.onClose?.()
      }
      try {
        const localEnv = requireActiveEnvironment()
        const handle = await getClientForEnvironment(localEnv).subscribe(
          'runtimeEnvironments.subscribe',
          {
            selector: args.selector,
            method: args.method,
            params: args.params,
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
            ...(args.expectedEnvironmentPairingRevision !== undefined
              ? { expectedEnvironmentPairingRevision: args.expectedEnvironmentPairingRevision }
              : {}),
            ...(args.expectedEnvironmentRuntimeId !== undefined
              ? { expectedEnvironmentRuntimeId: args.expectedEnvironmentRuntimeId }
              : {}),
            ...(args.background !== undefined ? { background: args.background } : {}),
            ...(args.wake !== undefined ? { wake: args.wake } : {}),
            ...(args.personAsked ? { personAsked: true } : {})
          },
          {
            onResponse: (envelope) => {
              if (!envelope.ok) {
                callbacks.onError?.(envelope.error)
                return
              }
              if (!isSubscribeEvent(envelope.result)) {
                return
              }
              const event = envelope.result
              if (event.kind === 'response') {
                callbacks.onResponse(event.response)
              } else if (event.kind === 'binary') {
                callbacks.onBinary?.(decodeBase64Bytes(event.base64))
              } else if (event.kind === 'error') {
                callbacks.onError?.(event.error)
              } else if (event.kind === 'close') {
                notifyClose()
              }
            },
            onBinary: callbacks.onBinary,
            onError: callbacks.onError,
            onClose: notifyClose
          },
          { signal: registration.controller.signal }
        )
        registration.handle = handle
        if (registration.controller.signal.aborted) {
          handle.unsubscribe()
          throw new Error('runtime_subscription_cancelled')
        }
        return handle
      } catch (error) {
        if (subscriptionId && pendingSubscriptions.get(subscriptionId) === registration) {
          pendingSubscriptions.delete(subscriptionId)
        }
        throw error
      }
    }
  }
}
