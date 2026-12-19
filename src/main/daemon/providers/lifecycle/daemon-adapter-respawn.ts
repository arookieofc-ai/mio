import { isHostShuttingDown } from '../../../startup/quit/host-shutdown-state'
import { takeDaemonAdoptionLeaseRelease } from '../../launch/daemon-endpoint-adoption'
import { daemonDiedRespawnMessage } from '../../launch/daemon-exit-record'
import type { DaemonSpawner } from '../../launch/daemon-spawner'
import { trackDaemonRetired } from '../../observability/daemon-lifecycle-event'
import type { DaemonRespawnReason } from '../adapter/daemon-pty-adapter-options'
import { isDaemonRestartInFlight } from './daemon-restart-state'

export function createDaemonAdapterRespawnHandler(
  spawner: DaemonSpawner
): (reason: DaemonRespawnReason) => Promise<void | (() => void)> {
  let deathPendingReport = false
  let deathReportedForOutage = false

  return async (reason) => {
    if (reason === 'daemon_died') {
      if (!deathReportedForOutage) {
        deathPendingReport = true
      }
      spawner.resetHandle()
      await spawner.ensureRunning({
        onLaunchAdmitted: () => {
          if (!deathPendingReport) {
            return
          }
          deathPendingReport = false
          deathReportedForOutage = true
          console.warn(daemonDiedRespawnMessage())
          // Synthetic exits during manual restart or host shutdown must not enter the crash bucket.
          if (!isDaemonRestartInFlight() && !isHostShuttingDown()) {
            trackDaemonRetired('died_respawn')
          }
        }
      })
      // Re-arm only after a replacement is live; failed retries still describe the same death.
      deathReportedForOutage = false
      deathPendingReport = false
    } else {
      await spawner.ensureRunning({
        replaceReason: reason,
        clearHandleOnAdmit: true
      })
    }
    return takeDaemonAdoptionLeaseRelease(spawner.getHandle())
  }
}
