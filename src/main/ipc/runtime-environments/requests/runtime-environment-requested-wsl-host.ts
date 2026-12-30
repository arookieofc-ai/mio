import {
  isWslHostRuntimeEnvironment,
  type KnownRuntimeEnvironment
} from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { resolveEnvironment } from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { getWslHostService } from '../../../wsl/host-lifecycle/wsl-host-service-instance'
import { isRuntimeEnvironmentManuallyDisconnected } from '../connectivity/runtime-environment-manual-disconnect'
import { wakeIdleStoppedWslHost } from '../managed-miod/runtime-environment-managed-tunnel'
import { runtimeEnvironmentRevisionFailure } from './runtime-environment-revision-guard'

export async function resolveRequestedWslHost(
  userDataPath: string,
  selector: string,
  method: string,
  options: {
    expectedEnvironmentPairingRevision?: number
    expectedEnvironmentRuntimeId?: string
    background?: boolean
    wake?: boolean
    personAsked?: boolean
  },
  signal?: AbortSignal
): Promise<{ environment: KnownRuntimeEnvironment; failure: RuntimeRpcResponse<never> | null }> {
  const environment = await resolveEnvironment(userDataPath, selector)
  const check = (current: KnownRuntimeEnvironment) =>
    runtimeEnvironmentRevisionFailure(
      current,
      options.expectedEnvironmentPairingRevision,
      method,
      options.expectedEnvironmentRuntimeId
    )
  const failure = check(environment)
  if (
    failure ||
    options.background ||
    !options.wake ||
    !isWslHostRuntimeEnvironment(environment) ||
    isRuntimeEnvironmentManuallyDisconnected(environment.id)
  ) {
    return { environment, failure }
  }
  signal?.throwIfAborted()
  await wakeIdleStoppedWslHost(environment.id)
  if (options.personAsked && !signal?.aborted) {
    await getWslHostService()?.reconnectRequested(environment.id)
  }
  signal?.throwIfAborted()
  const current = await resolveEnvironment(userDataPath, environment.id)
  return { environment: current, failure: check(current) }
}
