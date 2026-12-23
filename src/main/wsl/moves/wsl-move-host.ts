import { resolveEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { MIOD_NOT_WSL_HOST_LAUNCH_DEFERRAL_CODE } from '../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import { callRuntimeEnvironment } from '../../ipc/runtime-environments/requests/runtime-environment-transport-routing'
import type { WslMoveHost } from '../../persistence/moving-wsl-projects/execution/wsl-move-driver-ports'
import { wslDistroHolderKey } from '../discovery/wsl-distro-holder-record'
import {
  readWslDistroRegistryId,
  readWslDistroRegistryIdShared
} from '../discovery/wsl-distro-registry-id'
import { getWslHostService } from '../host-lifecycle/wsl-host-service-instance'
import { defaultWslMiodEnvironmentId } from '../miod/wsl-miod-environment-id'
import { wslMoveDestination, type HostRequest } from './wsl-move-destination'

export async function connectWslMoveHost(
  userDataPath: string,
  distro: string,
  mode: 'user' | 'automatic'
): Promise<(WslMoveHost & { request: HostRequest }) | null> {
  const service = getWslHostService()
  if (!service) {
    return null
  }
  const key = wslDistroHolderKey(distro)
  const environmentId = defaultWslMiodEnvironmentId(distro)
  const record = await service.recordForEnvironment(environmentId)
  if (!record || record.pendingStop || wslDistroHolderKey(record.distro) !== key) {
    return null
  }
  const distroGuid = await readWslDistroRegistryId(distro)
  if (!distroGuid || (record.distroId && record.distroId !== distroGuid)) {
    throw new Error('wsl_move_distro_identity_unverified')
  }
  if (!(await service.isConnected(environmentId))) {
    await (mode === 'user'
      ? service.connect(environmentId)
      : service.ensureForRuntimeCall(environmentId))
    if (!(await service.isConnected(environmentId))) {
      return null
    }
  }
  const environment = await resolveEnvironment(userDataPath, environmentId)
  const { runtimeId, miodDeployment } = environment
  if (
    !runtimeId ||
    environment.id !== environmentId ||
    miodDeployment?.kind !== 'wsl' ||
    wslDistroHolderKey(miodDeployment.distro) !== key ||
    miodDeployment.distroId !== distroGuid
  ) {
    throw new Error('wsl_move_host_identity_unverified')
  }
  const pairingRevision = environment.pairingRevision ?? environment.createdAt
  const request: HostRequest = async (method, params) => {
    const current = await service.recordForEnvironment(environmentId)
    const registryId =
      method === 'miod.migration.commitCatalog' || method === 'automation.update'
        ? await readWslDistroRegistryId(distro)
        : await readWslDistroRegistryIdShared(distro)
    if (
      service !== getWslHostService() ||
      !current ||
      current.pendingStop ||
      current.distroId !== distroGuid ||
      registryId !== distroGuid ||
      wslDistroHolderKey(current.distro) !== key ||
      !(await service.isConnected(environmentId))
    ) {
      throw new Error('wsl_move_host_changed')
    }
    const reply = await callRuntimeEnvironment(
      userDataPath,
      environmentId,
      method,
      params,
      60_000,
      pairingRevision,
      undefined,
      {
        expectedEnvironmentRuntimeId: runtimeId,
        preparation: { background: true }
      }
    )
    if (!reply.ok) {
      throw new Error(reply.error.message)
    }
    if (reply._meta.runtimeId !== runtimeId) {
      throw new Error('wsl_move_host_changed')
    }
    return reply.result
  }
  const destination = wslMoveDestination(request)
  const capabilities = await destination.catalog.readCapabilities()
  const status = service.getStatuses().find((row) => row.environmentId === environmentId)
  const code = status?.deferredUpdate?.code
  return {
    ...destination,
    request,
    environmentId,
    name: environment.name,
    distroGuid,
    capabilities,
    serverState:
      code === MIOD_NOT_WSL_HOST_LAUNCH_DEFERRAL_CODE
        ? 'restart-offered'
        : code
          ? 'update-pending'
          : 'current'
  }
}
