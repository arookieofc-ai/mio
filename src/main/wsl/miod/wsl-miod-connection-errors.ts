import type { WslRunningDistrosRead } from '../discovery/wsl-background-distro-gate'
import { wslDistroHolderKey } from '../discovery/wsl-distro-holder-record'
import type { WslMiodLaunch } from './wsl-miod-launch-contract'
import { confirmsRunning } from './wsl-miod-liveness-evidence'

type WslMiodDeferredLaunch = Extract<WslMiodLaunch, { outcome: 'deferred' }>

/** miod installed an update it may not activate yet (live terminals); nothing is listening. */
export class WslMiodLaunchDeferredError extends Error {
  constructor(readonly launch: WslMiodDeferredLaunch) {
    super(launch.reason)
    this.name = 'WslMiodLaunchDeferredError'
  }
}

/** A no-boot reconnect found the distro not confirmed running, so nothing was started. */
export class WslDistroNotRunningError extends Error {
  constructor(distro: string) {
    super(
      `The WSL distro ${distro} isn’t running, so Mio didn’t start it for a background request.`
    )
    this.name = 'WslDistroNotRunningError'
  }
}

/** A confirmed running-list read omitted the distro after a possible stop: a proven stop. */
export class WslDistroConfirmedStoppedError extends WslDistroNotRunningError {
  constructor(distro: string) {
    super(distro)
    this.name = 'WslDistroConfirmedStoppedError'
  }
}

/** A no-boot gate couldn't read WSL's running list: nothing was started, and the verdict is open. */
export class WslDistroUnverifiableConnectError extends Error {
  constructor(distro: string) {
    super(`WSL didn’t answer whether ${distro} is running, so Mio didn’t start anything there yet.`)
    this.name = 'WslDistroUnverifiableConnectError'
  }
}

export function requireConfirmedRunning(running: WslRunningDistrosRead, distro: string): boolean {
  if (running.status !== 'confirmed') {
    throw new WslDistroUnverifiableConnectError(distro)
  }
  return confirmsRunning(running, wslDistroHolderKey(distro))
}

export class WslMiodConnectionSupersededError extends Error {
  constructor(distro: string) {
    super(`The connection to the WSL distro ${distro} was closed while it was being opened.`)
    this.name = 'WslMiodConnectionSupersededError'
  }
}

/** A no-boot connect re-reads the running list just before anything spawns in the distro. */
export async function assertWslDistroMayStart(
  distro: string,
  requireRunning: ((distro: string) => Promise<boolean>) | undefined,
  isCurrent: () => boolean
): Promise<void> {
  if (!requireRunning) {
    return
  }
  const running = await requireRunning(distro)
  // A close during the read supersedes this connect before it deploys anything.
  if (!isCurrent()) {
    throw new WslMiodConnectionSupersededError(distro)
  }
  if (!running) {
    throw new WslDistroNotRunningError(distro)
  }
}

/** A no-boot gate refused before anything spawned: stopped, or the running list was unreadable. */
export class WslMiodNotInstalledError extends Error {
  constructor(distro: string) {
    super(`Mio's server isn't installed in ${distro}. Connect to install it.`)
    this.name = 'WslMiodNotInstalledError'
  }
}

export function joinUnlessRefused<T>(
  pending: Promise<T>,
  { requireInstalled }: { requireInstalled?: boolean },
  connectOwn: () => Promise<T>
): Promise<T> {
  return requireInstalled
    ? pending
    : pending.catch((error: unknown) => {
        if (error instanceof WslMiodNotInstalledError) {
          return connectOwn()
        }
        throw error
      })
}

export function isNoBootRefusal(error: unknown): boolean {
  return (
    error instanceof WslDistroNotRunningError || error instanceof WslDistroUnverifiableConnectError
  )
}

/** Failures the connection's status must not report as `failed`: liveness owns those verdicts. */
export function isQuietConnectFailure(error: unknown): boolean {
  return (
    error instanceof WslMiodConnectionSupersededError ||
    error instanceof WslMiodNotInstalledError ||
    isNoBootRefusal(error)
  )
}
