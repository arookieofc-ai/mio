import {
  isReversePeerRuntimeEnvironment,
  redactRuntimeEnvironment
} from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  addEnvironmentFromPairingCode,
  listEnvironments,
  removeEnvironment,
  resolveEnvironment,
  setEnvironmentAllowReversePeer
} from '../../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { handleRuntimeEnvironmentSubscribe } from './runtime-environment-subscription-open'
import {
  RuntimeEnvironmentsAddFromPairingCodeParams,
  RuntimeEnvironmentsCallParams,
  RuntimeEnvironmentsConnectParams,
  RuntimeEnvironmentsGetStatusParams,
  RuntimeEnvironmentsRepairFromPairingCodeParams,
  RuntimeEnvironmentsSelectorParams,
  RuntimeEnvironmentsSetReverseAccessParams,
  RuntimeEnvironmentsSubscribeParams,
  RuntimeEnvironmentsVerifyAndAddParams
} from '../../../../../shared/rpc-contract/runtime-environments/runtime-environments-params'
import {
  closeRemoteRuntimeRequestConnection,
  getRuntimeEnvironmentStatusSnapshots,
  retryAllRemoteRuntimeSharedControlConnections,
  syncReversePeerAccessState
} from '../../../../ipc/runtime-environments/connections/runtime-environment-request-connections'
import { reversePeerConnectionRegistry } from '../../full-duplex/reverse-peer-registry'
import {
  clearRuntimeEnvironmentManualDisconnect,
  markRuntimeEnvironmentManuallyDisconnected
} from '../../../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { callRuntimeEnvironment } from '../../../../ipc/runtime-environments/requests/runtime-environment-transport-routing'
import { getRuntimeEnvironmentStatus } from '../../../../ipc/runtime-environments/status/runtime-environment-status-probe'
import { getProfileUserDataPath } from '../../../../mio-profiles/profile-storage-paths'
import { defineMethod, defineStreamingMethod } from '../../core'
import {
  repairRuntimeEnvironmentPairing,
  verifyAndAddRuntimeEnvironment
} from './runtime-environment-pairing-service'
import { PEER_REVERSE_RPC_METHODS } from './peer-reverse-rpc-methods'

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
    handler: (params) => verifyAndAddRuntimeEnvironment(getProfileUserDataPath(), params)
  }),
  defineMethod({
    name: 'runtimeEnvironments.repairFromPairingCode',
    permission: 'host-admin',
    params: RuntimeEnvironmentsRepairFromPairingCodeParams,
    handler: ({ selector, pairingCode }) =>
      repairRuntimeEnvironmentPairing(getProfileUserDataPath(), { selector, pairingCode })
  }),
  defineMethod({
    name: 'runtimeEnvironments.setReverseAccess',
    permission: 'host-admin',
    params: RuntimeEnvironmentsSetReverseAccessParams,
    handler: async ({ selector, allowReversePeer }) => {
      const userDataPath = getProfileUserDataPath()
      const updated = await setEnvironmentAllowReversePeer(userDataPath, selector, allowReversePeer)
      await syncReversePeerAccessState(userDataPath, updated.id, allowReversePeer)
      return { environment: redactRuntimeEnvironment(updated) }
    }
  }),
  defineMethod({
    name: 'runtimeEnvironments.remove',
    permission: 'host-admin',
    params: RuntimeEnvironmentsSelectorParams,
    handler: async ({ selector }) => {
      const userDataPath = getProfileUserDataPath()
      const existing = await resolveEnvironment(userDataPath, selector)
      if (isReversePeerRuntimeEnvironment(existing)) {
        reversePeerConnectionRegistry.unregisterEnvironment(existing.id)
      }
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
      if (isReversePeerRuntimeEnvironment(existing)) {
        reversePeerConnectionRegistry.unregisterEnvironment(
          existing.id,
          'Disconnected peer on this computer.'
        )
      }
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
    handler: handleRuntimeEnvironmentSubscribe
  })
] as const

export const RUNTIME_ENV_METHODS = [
  ...RUNTIME_ENVIRONMENTS_METHODS,
  ...PEER_REVERSE_RPC_METHODS
] as const
