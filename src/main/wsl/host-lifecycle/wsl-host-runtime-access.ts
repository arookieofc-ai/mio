/** Removal and liveness read the host through saved environment pairing and routed RPC, never a raw offer. */
import { callRuntimeEnvironment } from '../../ipc/runtime-environments/requests/runtime-environment-transport-routing'
import { isRemoteRuntimeConnectionReady } from '../../ipc/runtime-environments/connections/runtime-environment-request-connections'
import { resolveEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { getPreferredPairedRuntimeConnection } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { requestMiodTerminalCensus } from '../../managed-server/lifecycle/miod-terminal-census-client'
import type { WslHostRuntimeAccess } from './wsl-host-server-stop'

export function wslHostRuntimeAccess(getUserDataPath: () => string): WslHostRuntimeAccess {
  return {
    isReady: async (environmentId) =>
      isRemoteRuntimeConnectionReady(
        environmentId,
        getPreferredPairedRuntimeConnection(
          await resolveEnvironment(getUserDataPath(), environmentId)
        )
      ),
    call: async (environmentId, method, params) => {
      const response = await callRuntimeEnvironment(
        getUserDataPath(),
        environmentId,
        method,
        params
      )
      if (!response.ok) {
        throw new Error(response.error.message)
      }
      return response.result
    },
    census: async (environmentId) =>
      requestMiodTerminalCensus(
        getPreferredPairedRuntimeConnection(
          await resolveEnvironment(getUserDataPath(), environmentId)
        ),
        0
      )
  }
}
