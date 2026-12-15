import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { isDirectUserPairedRuntimeEnvironment } from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { useAppStore } from '@/store/index'

/** A refused request may beat host status there; one forced check lets the failed card offer Re-pair. */
export function verifyRefusingHost(hostId: string | null | undefined, error: unknown): void {
  const host = hostId ? parseExecutionHostId(hostId) : null
  if (host?.kind !== 'runtime' || !(error instanceof RuntimeRpcCallError)) {
    return
  }
  const environment = useAppStore
    .getState()
    .runtimeEnvironments.find((entry) => entry.id === host.environmentId)
  // Managed, Connect and Relay hosts own their recovery; a forced check would bypass their backoff.
  if (
    error.code !== 'unauthorized' ||
    !environment ||
    !isDirectUserPairedRuntimeEnvironment(environment)
  ) {
    return
  }
  void window.api.runtimeEnvironments
    .getStatus({ selector: host.environmentId, timeoutMs: 10_000, force: true })
    .catch(() => null)
    .then(() => useAppStore.getState().readRuntimeHostStatusSnapshots())
    .catch(() => {})
}
