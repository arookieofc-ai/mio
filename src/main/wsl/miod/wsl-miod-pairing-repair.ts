/** Use the managed repair gate for refused WSL enrollment: serialize, cap attempts and require the pinned host key. Read new offers inside the local distro. */
import { resolveEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import {
  findWslHostDeployment,
  refreshWslHostPairing
} from '../../../shared/remote-runtime/host-store/runtime-environment-wsl-host-store'
import type { KnownRuntimeEnvironment } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { readActiveManagedMiodReadiness } from '../../managed-server/lifecycle/miod-managed-bound-port'
import {
  ManagedMiodPairingRepairs,
  type ManagedMiodPairingRepairDeps
} from '../../managed-server/lifecycle/miod-managed-pairing-repair'
import { MiodManagedPairingRepairFailedError } from '../../managed-server/lifecycle/miod-managed-pairing-repair-failure'
import { notifyManagedMiodPairingRepaired } from '../../managed-server/lifecycle/miod-managed-pairing-repaired-listener'
import type { WslMiodHostTarget } from './wsl-miod-host-target'
import {
  type WslMiodHostTransport,
  createWslMiodHostTransportAsync
} from './wsl-miod-host-transport'
import type { WslMiodPairingRecovery } from './wsl-miod-pairing-identity'

type WslMiodHostAccess = { target: WslMiodHostTarget; connection: WslMiodHostTransport }

export function liveWslMiodPairingRepairDeps(
  userDataPath: string
): ManagedMiodPairingRepairDeps<WslMiodHostAccess> {
  const record = async (environmentId: string) => {
    const found = await findWslHostDeployment(userDataPath, environmentId)
    if (!found) {
      throw new MiodManagedPairingRepairFailedError('this server is not a WSL host')
    }
    return found
  }
  return {
    resolve: async (environmentId) => await resolveEnvironment(userDataPath, environmentId),
    connect: async (environment: KnownRuntimeEnvironment) => {
      const target: WslMiodHostTarget = {
        kind: 'wsl',
        id: environment.id,
        distro: (await record(environment.id)).distro,
        label: environment.name
      }
      return { target, connection: await createWslMiodHostTransportAsync({ target }) }
    },
    readReadiness: async (access) => {
      try {
        return await readActiveManagedMiodReadiness(access)
      } finally {
        access.connection.dispose()
      }
    },
    ports: async (environment) => {
      const found = await findWslHostDeployment(userDataPath, environment.id)
      return found ? { localPort: found.localPort, remotePort: found.remotePort } : null
    },
    refresh: async (environmentId, pairingCode) => {
      const { localPort, remotePort } = await record(environmentId)
      return (
        await refreshWslHostPairing(userDataPath, environmentId, {
          pairingCode,
          localPort,
          remotePort
        })
      ).environment
    },
    repaired: notifyManagedMiodPairingRepaired,
    now: Date.now
  }
}

/** One gate per desktop, so the cap and a standing failure hold across every WSL connect. */
export function createWslMiodPairingRecovery(
  userDataPath: string,
  deps: ManagedMiodPairingRepairDeps<WslMiodHostAccess> = liveWslMiodPairingRepairDeps(userDataPath)
): Omit<WslMiodPairingRecovery, 'environmentId'> {
  return { repairs: new ManagedMiodPairingRepairs(deps), resolve: deps.resolve }
}
