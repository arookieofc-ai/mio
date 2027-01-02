import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { classifyDaemonAppVersionMatch } from '../../../shared/telemetry/daemon-adoption-telemetry'
import type { NodeDaemonRun } from '../launch/node-daemon-run-record'
import { trackDaemonFoundEnded } from './daemon-lifecycle-event'

// Daemons launched or adopted by this app session report in-session death via `died_respawn`.
const observedSessionNonces = new Set<string>()

export function noteObservedDaemonLaunchNonce(launchNonce: string | null | undefined): void {
  if (launchNonce) {
    observedSessionNonces.add(launchNonce)
  }
}

function readCurrentAppVersion(): string | null {
  try {
    return getAppEnvironment().getVersion()
  } catch {
    return null
  }
}

export function reportFoundDaemonEnd({ launchNonce, pid, appVersion }: NodeDaemonRun): void {
  if (observedSessionNonces.has(launchNonce)) {
    return
  }
  observedSessionNonces.add(launchNonce)
  console.warn(`[daemon] The last Node terminal daemon crashed (pid ${pid})`)
  const currentVersion = readCurrentAppVersion()
  trackDaemonFoundEnded(
    currentVersion === null ? 'unknown' : classifyDaemonAppVersionMatch(appVersion, currentVersion)
  )
}
