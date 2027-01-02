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
import { hostAdminMethod } from '../method-by-permission'
import { defineStreamingMethod } from '../../core'
import {
  repairRuntimeEnvironmentPairing,
  verifyAndAddRuntimeEnvironment
} from './runtime-environment-pairing-service'
import { PEER_REVERSE_RPC_METHODS } from './peer-reverse-rpc-methods'

export const RUNTIME_ENVIRONMENTS_METHODS = [
  hostAdminMethod('runtimeEnvironments.list', null, async () => ({
    environments: (await listEnvironments(getProfileUserDataPath())).map(redactRuntimeEnvironment)
  })),
  hostAdminMethod('runtimeEnvironments.getStatusSnapshots', null, () => ({
    snapshots: getRuntimeEnvironmentStatusSnapshots()
  })),
  hostAdminMethod(
    'runtimeEnvironments.resolve',
    RuntimeEnvironmentsSelectorParams,
    async ({ selector }) => ({
      environment: redactRuntimeEnvironment(
        await resolveEnvironment(getProfileUserDataPath(), selector)
      )
    })
  ),
  hostAdminMethod(
    'runtimeEnvironments.addFromPairingCode',
    RuntimeEnvironmentsAddFromPairingCodeParams,
    async ({ name, pairingCode }) => {
      const environment = await addEnvironmentFromPairingCode(getProfileUserDataPath(), {
        name,
        pairingCode
      })
      clearRuntimeEnvironmentManualDisconnect(environment.id)
      return { environment: redactRuntimeEnvironment(environment) }
    }
  ),
  hostAdminMethod(
    'runtimeEnvironments.verifyAndAddFromPairingCode',
    RuntimeEnvironmentsVerifyAndAddParams,
    (params) => verifyAndAddRuntimeEnvironment(getProfileUserDataPath(), params)
  ),
  hostAdminMethod(
    'runtimeEnvironments.repairFromPairingCode',
    RuntimeEnvironmentsRepairFromPairingCodeParams,
    ({ selector, pairingCode }) =>
      repairRuntimeEnvironmentPairing(getProfileUserDataPath(), { selector, pairingCode })
  ),
  hostAdminMethod(
    'runtimeEnvironments.setReverseAccess',
    RuntimeEnvironmentsSetReverseAccessParams,
    async ({ selector, allowReversePeer }) => {
      const userDataPath = getProfileUserDataPath()
      const updated = await setEnvironmentAllowReversePeer(userDataPath, selector, allowReversePeer)
      await syncReversePeerAccessState(userDataPath, updated.id, allowReversePeer)
      return { environment: redactRuntimeEnvironment(updated) }
    }
  ),
  hostAdminMethod(
    'runtimeEnvironments.remove',
    RuntimeEnvironmentsSelectorParams,
    async ({ selector }) => {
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
  ),
  hostAdminMethod(
    'runtimeEnvironments.disconnect',
    RuntimeEnvironmentsSelectorParams,
    async ({ selector }) => {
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
  ),
  hostAdminMethod(
    'runtimeEnvironments.connect',
    RuntimeEnvironmentsConnectParams,
    async ({ selector, timeoutMs }) => {
      const userDataPath = getProfileUserDataPath()
      const existing = await resolveEnvironment(userDataPath, selector)
      clearRuntimeEnvironmentManualDisconnect(existing.id)
      return getRuntimeEnvironmentStatus(userDataPath, existing.id, timeoutMs, {
        reconnect: true,
        force: true
      })
    }
  ),
  hostAdminMethod(
    'runtimeEnvironments.getStatus',
    RuntimeEnvironmentsGetStatusParams,
    ({ selector, timeoutMs, observeOnly, force }) =>
      getRuntimeEnvironmentStatus(getProfileUserDataPath(), selector, timeoutMs, {
        ...(observeOnly ? { observeOnly } : {}),
        ...(force ? { force } : {})
      })
  ),
  hostAdminMethod(
    'runtimeEnvironments.call',
    RuntimeEnvironmentsCallParams,
    ({ selector, method, params, timeoutMs, expectedEnvironmentPairingRevision, ...options }) =>
      callRuntimeEnvironment(
        getProfileUserDataPath(),
        selector,
        method,
        params,
        timeoutMs,
        expectedEnvironmentPairingRevision,
        undefined,
        options
      )
  ),
  hostAdminMethod('runtimeEnvironments.retryConnectionsNow', null, () => {
    retryAllRemoteRuntimeSharedControlConnections()
    return { retried: true }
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
