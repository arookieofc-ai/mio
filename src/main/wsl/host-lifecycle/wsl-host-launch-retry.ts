import type { WslHostDeploymentRecord } from '../../../shared/remote-runtime/host-store/wsl-host-deployment-store'
import { deferUntilWslDistroRunning } from '../discovery/wsl-background-distro-gate'
import type { WslHostLaunchPort } from './wsl-host-launch-connect'

const RETRY_DELAYS_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000]

export type LaunchDeferral = {
  untilRunning: (record: WslHostDeploymentRecord) => void
  retryLater: (record: WslHostDeploymentRecord) => void
}

export function launchDeferrals(
  port: WslHostLaunchPort,
  attempt: (environmentId: string, deferral: LaunchDeferral, retry: boolean) => Promise<void>
): LaunchDeferral {
  const cancels = new Map<string, () => void>()
  const failures = new Map<string, number>()
  let unsubscribe: (() => void) | null = null
  const settle = (environmentId: string): void => {
    cancels.get(environmentId)?.()
    cancels.delete(environmentId)
    if (cancels.size === 0) {
      unsubscribe?.()
      unsubscribe = null
    }
  }
  const hold = (
    environmentId: string,
    wait: (run: () => Promise<void>) => (() => void) | void
  ): void => {
    if (port.signal.aborted) {
      return
    }
    unsubscribe ??= port.onStatusesChanged(() => {
      for (const id of cancels.keys()) {
        const state = port.status(id)?.state
        if (state === 'ready' || state === 'connecting') {
          settle(id)
        }
      }
      if ([...cancels.keys()].some((id) => !port.status(id))) {
        void port
          .records()
          .then((records) => {
            for (const id of cancels.keys()) {
              if (!records.some((record) => record.environmentId === id)) {
                settle(id)
              }
            }
          })
          .catch(() => {})
      }
    })
    cancels.get(environmentId)?.()
    const cancel = wait(() => {
      const retry = failures.has(environmentId)
      settle(environmentId)
      return attempt(environmentId, deferral, retry)
    })
    cancels.set(environmentId, cancel ?? (() => {}))
  }
  const deferral: LaunchDeferral = {
    untilRunning: ({ distro, environmentId }) => {
      const deferUntilRunning = port.deps.deferUntilRunning ?? deferUntilWslDistroRunning
      hold(environmentId, (run) =>
        deferUntilRunning(distro, `wsl-host-launch:${environmentId}`, run)
      )
    },
    retryLater: (record) => {
      const { environmentId } = record
      const failed = failures.get(environmentId) ?? 0
      failures.set(environmentId, failed + 1)
      hold(environmentId, (run) => {
        const delay = RETRY_DELAYS_MS[Math.min(failed, RETRY_DELAYS_MS.length - 1)]
        const timer = setTimeout(() => {
          if (port.status(environmentId)?.state === 'distro-stopped') {
            deferral.untilRunning(record)
            return
          }
          void run().catch(() => {})
        }, delay)
        timer.unref?.()
        return () => clearTimeout(timer)
      })
    }
  }
  port.signal.addEventListener(
    'abort',
    () => {
      for (const id of cancels.keys()) {
        settle(id)
      }
    },
    { once: true }
  )
  return deferral
}
