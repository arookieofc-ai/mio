import { readFile } from 'node:fs/promises'
import { getDaemonPidPath } from './daemon-spawner'
import {
  unlinkDaemonPidFileWhenAsync,
  unlinkOwnedDaemonPidFileAsync
} from './daemon-owned-artifact-cleanup'
import {
  endpointIsProvenDead,
  probeSocketConnect,
  type SocketProbeOutcome
} from '../endpoint/publication/daemon-endpoint-probe'
import {
  parseDaemonPidFile,
  type ParsedDaemonPid
} from '../endpoint/identity/daemon-pid-file-parse'
import {
  inspectDaemonProcessIdentity,
  isNoSuchProcessError
} from '../endpoint/identity/daemon-pid-identity'
import { hasErrorCode } from '../endpoint/identity/daemon-process-inspection'
import { PROTOCOL_VERSION } from '../protocol/daemon-protocol-version'
import { removeNodeDaemonRun } from './node-daemon-run-record'

const KILL_WAIT_MS = 3_000
const KILL_POLL_MS = 100
// SIGKILL waits for uninterruptible syscalls, so signal delivery alone does not confirm exit.
const SIGKILL_CONFIRM_WAIT_MS = 1_000

async function waitForProcessExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      return isNoSuchProcessError(error)
    }
    if (Date.now() >= deadline) {
      return false
    }
    await new Promise((resolve) => setTimeout(resolve, KILL_POLL_MS))
  }
}

function sameOwnerIdentity(left: ParsedDaemonPid, right: ParsedDaemonPid): boolean {
  return (
    left.pid === right.pid &&
    left.startedAtMs === right.startedAtMs &&
    left.launchNonce === right.launchNonce
  )
}

/** Inject probe verdicts because non-socket errno differs across platforms (macOS ENOTSOCK, Linux refused). */
export type StaleDaemonKillOptions = {
  probeEndpoint?: (socketPath: string) => Promise<SocketProbeOutcome>
  /** Incumbent observed before its record vanished; enables wait-only exit-drain confirmation. */
  expectedOwner?: ParsedDaemonPid
  /** Cancellation for the drain wait; a canceled wait must not authorize a competing replacement. */
  isCanceled?: () => boolean
  /** Override how long a vanished-record drain wait polls (tests). */
  exitDrainWaitMs?: number
}

export type StaleDaemonKillOutcome = {
  /** Confirmed daemon exit for replacement telemetry. */
  killed: boolean
  /** Daemon absence is unproven; preserve its artifacts and do not fork a competing daemon. */
  liveOwnerSurvived: boolean
}

/**
 * Wait-only drain confirmation for a retiring owner that unlinked its record and closed its
 * endpoint before its process exited: never signals and never unlinks, judges the owner by
 * identity so a recycled PID cannot stall it, aborts on cancellation, and stops the moment
 * the endpoint stops being proven dead.
 */
async function waitForDrainingOwnerExit(params: {
  owner: ParsedDaemonPid
  socketPath: string
  tokenPath: string
  probeEndpoint: (socketPath: string) => Promise<SocketProbeOutcome>
  waitMs: number
  isCanceled?: () => boolean
}): Promise<boolean> {
  const { owner, socketPath, tokenPath, probeEndpoint, waitMs, isCanceled } = params
  const deadline = Date.now() + waitMs
  for (;;) {
    const identity = await inspectDaemonProcessIdentity(
      owner.pid,
      socketPath,
      tokenPath,
      owner.startedAtMs
    )
    // Only a confirmed identity mismatch (including ESRCH) proves the incumbent gone.
    if (identity === 'mismatch') {
      return true
    }
    if (isCanceled?.() || Date.now() >= deadline) {
      return false
    }
    if (!endpointIsProvenDead(await probeEndpoint(socketPath))) {
      // A rebound or inconclusive endpoint must not authorize a competing replacement.
      return false
    }
    await new Promise((resolve) => setTimeout(resolve, KILL_POLL_MS))
  }
}

export async function killStaleDaemon(
  runtimeDir: string,
  socketPath: string,
  tokenPath: string,
  protocolVersion = PROTOCOL_VERSION,
  options?: StaleDaemonKillOptions
): Promise<StaleDaemonKillOutcome> {
  const probeEndpoint = options?.probeEndpoint ?? probeSocketConnect
  const pidPath = getDaemonPidPath(runtimeDir, protocolVersion)
  let killedDaemon = false
  let liveOwnerSurvived = false
  // Capture the inspected owner so cleanup cannot remove a later incarnation's record.
  let recordedOwner: ParsedDaemonPid | null = null
  let malformedRecord = false
  try {
    const parsedPid = parseDaemonPidFile(await readFile(pidPath, 'utf8'))
    recordedOwner = parsedPid
    malformedRecord = parsedPid === null
    if (
      parsedPid &&
      options?.expectedOwner &&
      !sameOwnerIdentity(options.expectedOwner, parsedPid)
    ) {
      // The endpoint or its record rebound to a different incarnation; never signal or unlink it.
      return { killed: false, liveOwnerSurvived: true }
    }
    const identity = parsedPid
      ? await inspectDaemonProcessIdentity(
          parsedPid.pid,
          socketPath,
          tokenPath,
          parsedPid.startedAtMs
        )
      : 'mismatch'
    if (
      parsedPid &&
      identity === 'unknown' &&
      !endpointIsProvenDead(await probeEndpoint(socketPath))
    ) {
      // Neither failed inspection nor an inconclusive endpoint probe proves the owner gone.
      console.warn(
        '[daemon] Preserving daemon that could not be inspected: reason=identity_probe_failed'
      )
      return { killed: false, liveOwnerSurvived: true }
    }
    if (parsedPid && identity === 'match') {
      const { pid, startedAtMs } = parsedPid
      try {
        process.kill(pid, 'SIGTERM')
      } catch (error) {
        // Only ESRCH proves absence; other errors must not authorize a competing daemon.
        if (!isNoSuchProcessError(error)) {
          return { killed: false, liveOwnerSurvived: true }
        }
      }
      let exited = await waitForProcessExit(pid, KILL_WAIT_MS)
      if (!exited) {
        // Recheck identity after waiting so PID reuse cannot direct SIGKILL at an unrelated process.
        const recheck = await inspectDaemonProcessIdentity(pid, socketPath, tokenPath, startedAtMs)
        if (recheck === 'mismatch') {
          console.warn('[daemon] Skipping SIGKILL for stale daemon: reason=pid_recycled')
          exited = true
        } else if (recheck === 'unknown') {
          // Unknown identity permits reclamation only when the endpoint is proven dead.
          if (endpointIsProvenDead(await probeEndpoint(socketPath))) {
            console.warn('[daemon] Skipping SIGKILL for stale daemon: reason=pid_recycled')
            exited = true
          } else {
            console.warn(
              '[daemon] Preserving daemon that could not be identified: reason=identity_probe_failed'
            )
            liveOwnerSurvived = true
          }
        } else {
          // Remove the crash marker before SIGKILL: an app-killed daemon cannot remove it itself.
          await removeNodeDaemonRun(runtimeDir, parsedPid.launchNonce ?? null)
          try {
            process.kill(pid, 'SIGKILL')
          } catch (error) {
            exited = isNoSuchProcessError(error)
          }
          // A process in an uninterruptible syscall may survive SIGKILL until the syscall returns.
          exited = exited || (await waitForProcessExit(pid, SIGKILL_CONFIRM_WAIT_MS))
          if (!exited) {
            console.warn('[daemon] Daemon survived SIGKILL: reason=unconfirmed_exit')
          }
        }
      }
      killedDaemon = exited
      // Unconfirmed exit preserves ownership to prevent a competing replacement.
      liveOwnerSurvived = liveOwnerSurvived || !exited
    }
  } catch (error) {
    // A retiring daemon unlinks its record and closes its endpoint before its process exits.
    if (
      hasErrorCode(error, 'ENOENT') &&
      options?.expectedOwner &&
      endpointIsProvenDead(await probeEndpoint(socketPath))
    ) {
      const exited = await waitForDrainingOwnerExit({
        owner: options.expectedOwner,
        socketPath,
        tokenPath,
        probeEndpoint,
        waitMs: options.exitDrainWaitMs ?? KILL_WAIT_MS,
        isCanceled: options.isCanceled
      })
      if (!exited) {
        // Still draining, canceled, or rebound: preserve instead of forking a competing daemon.
        console.warn(
          '[daemon] Preserved daemon whose record vanished before its exit drain finished'
        )
        return { killed: false, liveOwnerSurvived: true }
      }
      await removeNodeDaemonRun(runtimeDir, options.expectedOwner.launchNonce ?? null)
    }
    // Preserve endpoint probing below when the PID record cannot be inspected.
  }

  if (liveOwnerSurvived) {
    // Keep the exclusive PID claim when shutdown cannot establish absence.
    return { killed: killedDaemon, liveOwnerSurvived }
  }

  // Fence removal to the inspected record so a concurrent replacement keeps its ownership.
  if (recordedOwner) {
    await unlinkOwnedDaemonPidFileAsync(pidPath, recordedOwner.pid, recordedOwner.launchNonce)
    if (killedDaemon) {
      await removeNodeDaemonRun(runtimeDir, recordedOwner.launchNonce ?? null)
    }
  }

  // Only publishers replace dead endpoints; this probe is advisory and never removes another daemon's name.
  const endpointOutcome = await probeEndpoint(socketPath)
  // A replacement cannot publish over a retained malformed record, so an inconclusive probe declines it.
  if (endpointOutcome === 'connected' || (malformedRecord && endpointOutcome === 'unknown')) {
    return { killed: killedDaemon, liveOwnerSurvived: true }
  }
  if (malformedRecord && endpointIsProvenDead(endpointOutcome)) {
    // A publishing daemon's record is empty until written, so reclaim malformed records only once its endpoint is dead.
    await unlinkDaemonPidFileWhenAsync(pidPath, (content) => parseDaemonPidFile(content) === null)
  }
  return { killed: killedDaemon, liveOwnerSurvived }
}
