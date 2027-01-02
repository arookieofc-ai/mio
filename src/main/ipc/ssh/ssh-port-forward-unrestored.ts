import { createSshPortForwardFailureTracker } from '../../miod/host-runtime/miod-ssh-port-forward-backoff'
import type { ForwardMapping } from '../../ssh/port-forwarding/saved-port-forward-list'
import { getSshTargetRegistryStore } from '../../ssh/targets/ssh-target-registry'
import { portForwardManager } from './ssh-ipc-context'

// IPC and the daemon have independent live forwards and retry histories.
const failures = createSshPortForwardFailureTracker({
  listLiveForwards: (targetId) => portForwardManager?.listForwards(targetId) ?? [],
  getSavedForwards: (targetId) =>
    getSshTargetRegistryStore()?.getTarget(targetId)?.portForwards ?? []
})

export const isForwardBackingOff = failures.isBackingOff
export const recordForwardStarted = failures.recordStarted
export const forgetForwardFailures = failures.forgetTarget
export const listUnrestoredPortForwards = failures.listUnrestored

export function recordForwardFailure(
  targetId: string,
  forward: ForwardMapping,
  error: unknown,
  kind: 'start' | 'exit' = 'start'
): void {
  failures.recordFailure(targetId, forward, error, kind)
}
