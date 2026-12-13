import {
  getPreferredPairedRuntimeConnection,
  redactRuntimeEnvironment
} from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  addEnvironmentFromPairingCode,
  listEnvironments,
  removeEnvironment,
  resolveEnvironment
} from '../../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import { subscribeRemoteRuntimeTransport } from '../../../../../shared/remote-runtime/requests/remote-runtime-subscription-transport'
import type { RemoteRuntimeTransportSubscription } from '../../../../../shared/remote-runtime/requests/remote-runtime-subscription-contract'
import {
  RuntimeEnvironmentsAddFromPairingCodeParams,
  RuntimeEnvironmentsCallParams,
  RuntimeEnvironmentsConnectParams,
  RuntimeEnvironmentsGetStatusParams,
  RuntimeEnvironmentsRepairFromPairingCodeParams,
  RuntimeEnvironmentsSelectorParams,
  RuntimeEnvironmentsSubscribeParams,
  RuntimeEnvironmentsVerifyAndAddParams,
  type RuntimeEnvironmentsSubscribeEvent
} from '../../../../../shared/rpc-contract/runtime-environments/runtime-environments-params'
import {
  closeRemoteRuntimeRequestConnection,
  getRuntimeEnvironmentStatusSnapshots,
  retryAllRemoteRuntimeSharedControlConnections
} from '../../../../ipc/runtime-environments/connections/runtime-environment-request-connections'
import {
  clearRuntimeEnvironmentManualDisconnect,
  isRuntimeEnvironmentManuallyDisconnected,
  markRuntimeEnvironmentManuallyDisconnected,
  runtimeEnvironmentManualDisconnectReason
} from '../../../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { runtimeEnvironmentRevisionFailure } from '../../../../ipc/runtime-environments/requests/runtime-environment-revision-guard'
import { callRuntimeEnvironment } from '../../../../ipc/runtime-environments/requests/runtime-environment-transport-routing'
import { getRuntimeEnvironmentStatus } from '../../../../ipc/runtime-environments/status/runtime-environment-status-probe'
import { getProfileUserDataPath } from '../../../../mio-profiles/profile-storage-paths'
import { defineMethod, defineStreamingMethod } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'
import {
  repairRuntimeEnvironmentPairing,
  verifyAndAddRuntimeEnvironment
} from './runtime-environment-pairing-service'

const DEFAULT_SUBSCRIBE_TIMEOUT_MS = 15_000

export const RUNTIME_ENVIRONMENTS_METHODS = [
  defineMethod({
    name: 'runtimeEnvironments.list',
    permission: 'host-admin',
    params: null,
    handler: async () => ({
      environments: (await listEnvironments(getProfileUserDataPath())).map(redactRuntimeEnvironment)
    })
  }),
  defineMethod({
    name: 'runtimeEnvironments.getStatusSnapshots',
    permission: 'host-admin',
    params: null,
    handler: () => ({
      snapshots: getRuntimeEnvironmentStatusSnapshots()
    })
  }),
  defineMethod({
    name: 'runtimeEnvironments.resolve',
    permission: 'host-admin',
    params: RuntimeEnvironmentsSelectorParams,
    handler: async ({ selector }) => ({
      environment: redactRuntimeEnvironment(
        await resolveEnvironment(getProfileUserDataPath(), selector)
      )
    })
  }),
  defineMethod({
    name: 'runtimeEnvironments.addFromPairingCode',
    permission: 'host-admin',
    params: RuntimeEnvironmentsAddFromPairingCodeParams,
    handler: async ({ name, pairingCode }) => {
      const environment = await addEnvironmentFromPairingCode(getProfileUserDataPath(), {
        name,
        pairingCode
      })
      clearRuntimeEnvironmentManualDisconnect(environment.id)
      return { environment: redactRuntimeEnvironment(environment) }
    }
  }),
  defineMethod({
    name: 'runtimeEnvironments.verifyAndAddFromPairingCode',
    permission: 'host-admin',
    params: RuntimeEnvironmentsVerifyAndAddParams,
    handler: ({ name, pairingCode, allowLoopback }) =>
      verifyAndAddRuntimeEnvironment(getProfileUserDataPath(), {
        name,
        pairingCode,
        allowLoopback
      })
  }),
  defineMethod({
    name: 'runtimeEnvironments.repairFromPairingCode',
    permission: 'host-admin',
    params: RuntimeEnvironmentsRepairFromPairingCodeParams,
    handler: ({ selector, pairingCode }) =>
      repairRuntimeEnvironmentPairing(getProfileUserDataPath(), { selector, pairingCode })
  }),
  defineMethod({
    name: 'runtimeEnvironments.remove',
    permission: 'host-admin',
    params: RuntimeEnvironmentsSelectorParams,
    handler: async ({ selector }) => {
      const userDataPath = getProfileUserDataPath()
      const existing = await resolveEnvironment(userDataPath, selector)
      closeRemoteRuntimeRequestConnection(existing.id)
      clearRuntimeEnvironmentManualDisconnect(existing.id)
      const removed = await removeEnvironment(userDataPath, existing.id)
      return { removed: redactRuntimeEnvironment(removed) }
    }
  }),
  defineMethod({
    name: 'runtimeEnvironments.disconnect',
    permission: 'host-admin',
    params: RuntimeEnvironmentsSelectorParams,
    handler: async ({ selector }) => {
      const existing = await resolveEnvironment(getProfileUserDataPath(), selector)
      markRuntimeEnvironmentManuallyDisconnected(existing.id)
      closeRemoteRuntimeRequestConnection(existing.id)
      return { disconnected: redactRuntimeEnvironment(existing) }
    }
  }),
  defineMethod({
    name: 'runtimeEnvironments.connect',
    permission: 'host-admin',
    params: RuntimeEnvironmentsConnectParams,
    handler: async ({ selector, timeoutMs }) => {
      const userDataPath = getProfileUserDataPath()
      const existing = await resolveEnvironment(userDataPath, selector)
      clearRuntimeEnvironmentManualDisconnect(existing.id)
      return getRuntimeEnvironmentStatus(userDataPath, existing.id, timeoutMs, {
        reconnect: true,
        force: true
      })
    }
  }),
  defineMethod({
    name: 'runtimeEnvironments.getStatus',
    permission: 'host-admin',
    params: RuntimeEnvironmentsGetStatusParams,
    handler: ({ selector, timeoutMs, observeOnly, force }) =>
      getRuntimeEnvironmentStatus(getProfileUserDataPath(), selector, timeoutMs, {
        ...(observeOnly ? { observeOnly } : {}),
        ...(force ? { force } : {})
      })
  }),
  defineMethod({
    name: 'runtimeEnvironments.call',
    permission: 'host-admin',
    params: RuntimeEnvironmentsCallParams,
    handler: ({
      selector,
      method,
      params,
      timeoutMs,
      responseTimeoutMs,
      expectedEnvironmentPairingRevision,
      expectedEnvironmentRuntimeId,
      background,
      wake
    }) =>
      callRuntimeEnvironment(
        getProfileUserDataPath(),
        selector,
        method,
        params,
        timeoutMs,
        expectedEnvironmentPairingRevision,
        undefined,
        {
          ...(expectedEnvironmentRuntimeId ? { expectedEnvironmentRuntimeId } : {}),
          ...(responseTimeoutMs !== undefined ? { responseTimeoutMs } : {}),
          ...(background !== undefined ? { background } : {}),
          ...(wake !== undefined ? { wake } : {})
        }
      )
  }),
  defineMethod({
    name: 'runtimeEnvironments.retryConnectionsNow',
    permission: 'host-admin',
    params: null,
    handler: () => {
      retryAllRemoteRuntimeSharedControlConnections()
      return { retried: true }
    }
  }),
  defineStreamingMethod({
    name: 'runtimeEnvironments.subscribe',
    permission: 'host-admin',
    params: RuntimeEnvironmentsSubscribeParams,
    handler: async (params, ctx, emit) => {
      const userDataPath = getProfileUserDataPath()
      const environment = await resolveEnvironment(userDataPath, params.selector)
      const revisionFailure = runtimeEnvironmentRevisionFailure(
        environment,
        params.expectedEnvironmentPairingRevision,
        params.method
      )
      if (revisionFailure) {
        emit({
          kind: 'response',
          response: revisionFailure
        } satisfies RuntimeEnvironmentsSubscribeEvent)
        emit({ kind: 'close' } satisfies RuntimeEnvironmentsSubscribeEvent)
        return
      }
      if (isRuntimeEnvironmentManuallyDisconnected(environment.id)) {
        emit({
          kind: 'error',
          error: {
            code: 'runtime_manually_disconnected',
            message: runtimeEnvironmentManualDisconnectReason(environment.id)
          }
        } satisfies RuntimeEnvironmentsSubscribeEvent)
        emit({ kind: 'close' } satisfies RuntimeEnvironmentsSubscribeEvent)
        return
      }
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
        const connection = getPreferredPairedRuntimeConnection(environment)
        const opened = await subscribeRemoteRuntimeTransport(
          connection,
          params.method,
          params.params,
          params.timeoutMs ?? DEFAULT_SUBSCRIBE_TIMEOUT_MS,
          {
            onResponse: (response) => emitEvent({ kind: 'response', response }),
            onBinary: (bytes) => {
              if (stream.isClosed()) {
                return
              }
              if (ctx.sendBinary) {
                ctx.sendBinary(bytes)
              } else {
                emitEvent({ kind: 'binary', base64: Buffer.from(bytes).toString('base64') })
              }
            },
            onError: (error) =>
              emitEvent({
                kind: 'error',
                error: { code: error.code, message: error.message }
              }),
            onClose: () => {
              emitEvent({ kind: 'close' })
              stream.close()
            }
          },
          {
            signal: abortController.signal,
            clientCapabilities: ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES,
            idlePassive: params.background
          }
        )
        if (stream.isClosed()) {
          opened.close()
          return
        }
        upstream = opened
        unregisterBinary =
          ctx.registerBinaryMessageHandler?.((bytes) => {
            opened.sendBinary(bytes)
          }) ?? null
        emitEvent({ kind: 'ready' })
      } catch (error) {
        cleanup()
        throw error
      }
    }
  })
] as const
