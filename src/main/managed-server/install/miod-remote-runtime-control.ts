import { MIOD_STARTUP_READINESS_TIMEOUT_MS } from '../../../shared/remote-runtime/miod-distribution/miod-profile-preflight'
import {
  miodLaunchCommand,
  parseMiodReadinessOutput,
  type MiodLaunchSpec,
  type MiodReadinessParse
} from './miod-remote-launch'
import {
  hasWindowsMiodLaunchReport,
  readWindowsMiodLaunchReport,
  readWindowsMiodSlotRuntime,
  readWindowsMiodSlotEntry,
  windowsMiodLaunchCommand,
  windowsMiodLaunchRuntimeCommand
} from './miod-remote-launch-windows'
import {
  MIOD_READINESS_WAIT_MAX_SECONDS,
  miodLaunchExitedDuringWait,
  miodReadinessWaitCommand,
  parseMiodReadinessWaitOutput
} from './miod-remote-readiness-wait'
import type { MiodHostTransport } from './miod-host-transport'
import { errorMessage } from '../../../shared/errors/error-message'
import {
  execCommand,
  isSshCommandExitError,
  isUnconfirmedSshCommandTermination
} from '../../ssh/remote-exec/remote-exec-command'
import {
  currentMiodFence,
  isMiodFenceLost,
  MiodFenceLostError,
  posixMiodFenceGuard
} from '../activation/miod-activation-fence-scope'
import { miodWindowsHomeOpCommand } from './miod-remote-windows-node'
import { WslDistroNotRunningError } from '../../wsl/miod/wsl-miod-connection-errors'
import { MIOD_WINDOWS_FENCE_ARG } from '../host-state/miod-windows-host-fence-ops'
import {
  isWindowsRemoteHost,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'

// Pause even after early host answers to avoid a tight retry loop.
const READINESS_RETRY_PAUSE_MS = 1_000

export type MiodRemoteExecTarget = {
  conn: MiodHostTransport
  host: RemoteHostPlatform
  signal?: AbortSignal
  /** Locates the runtime store for host-record scripts; required on Windows, unused elsewhere. */
  remoteHome?: string
}

/** A held activation fence must still name this run before any host step. */
export async function execMiodRemote(
  target: MiodRemoteExecTarget,
  command: string,
  signal = target.signal
): Promise<string> {
  const fence = currentMiodFence()
  const run = (line: string): Promise<string> =>
    execCommand(target.conn, line, {
      wrapCommand: target.host.commandDialect !== 'powershell',
      signal
    })
  try {
    if (!fence) {
      return await run(command)
    }
    if (!isWindowsRemoteHost(target.host)) {
      return await run(`${posixMiodFenceGuard(fence)} ${command}`)
    }
    // Host ops check ownership internally; other commands need a preceding check.
    if (!command.includes(MIOD_WINDOWS_FENCE_ARG) && target.remoteHome) {
      await run(miodWindowsHomeOpCommand(target.host, target.remoteHome, 'fence-check', []))
    }
    return await run(command)
  } catch (error) {
    if (isUnconfirmedSshCommandTermination(error)) {
      throw error
    }
    throw isMiodFenceLost(error) ? new MiodFenceLostError() : error
  }
}

/** Only confirmed failures use fallback; unconfirmed failures and lost fences propagate. */
export function execMiodRemoteOr(
  target: MiodRemoteExecTarget,
  command: string,
  fallback = ''
): Promise<string> {
  return execMiodRemote(target, command).catch((error: unknown) => {
    if (isUnconfirmedSshCommandTermination(error) || error instanceof MiodFenceLostError) {
      throw error
    }
    return fallback
  })
}

/** Recovery paths must finish even when the request that started them was cancelled. */
export function withoutAbortSignal<T extends { signal?: AbortSignal }>(
  options: T
): Omit<T, 'signal'> {
  const { signal: _signal, ...rest } = options
  return rest
}

export async function launchMiodAndAwaitReadiness(
  target: MiodRemoteExecTarget & {
    readinessTimeoutMs?: number
    sleep?: (ms: number) => Promise<void>
  },
  spec: MiodLaunchSpec
): Promise<MiodReadinessParse> {
  if (isWindowsRemoteHost(target.host)) {
    const slotAnswer = await execMiodRemote(
      target,
      windowsMiodLaunchRuntimeCommand(target.host, spec.remoteInstallDir)
    )
    const slotRuntime = readWindowsMiodSlotRuntime(slotAnswer)
    const slotEntry = readWindowsMiodSlotEntry(slotAnswer, target.host, spec.remoteInstallDir)
    readWindowsMiodLaunchReport(
      await windowsLaunchReportOutput(
        target,
        windowsMiodLaunchCommand(target.host, spec, slotRuntime, slotEntry)
      )
    )
  } else {
    await execMiodRemote(
      target,
      miodLaunchCommand(
        target.host,
        spec,
        target.conn.miodLaunchDetach ?? 'nohup',
        (await target.conn.miodLaunchEnv?.({ fullVersion: spec.fullVersion })) ?? []
      )
    )
  }
  const deadline = Date.now() + (target.readinessTimeoutMs ?? MIOD_STARTUP_READINESS_TIMEOUT_MS)
  const sleep = target.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  let last = parseMiodReadinessOutput('')
  let lastWaitError: unknown
  // Always read once, even if client scheduling outlasted the deadline.
  for (let first = true; first || Date.now() < deadline; first = false) {
    target.signal?.throwIfAborted()
    const waitSeconds = Math.min(
      MIOD_READINESS_WAIT_MAX_SECONDS,
      Math.ceil((deadline - Date.now()) / 1000)
    )
    let output: string
    try {
      output = await execMiodRemote(
        target,
        miodReadinessWaitCommand(target.host, spec.remoteInstallDir, waitSeconds)
      )
    } catch (error) {
      if (
        (error instanceof Error && error.name === 'AbortError') ||
        isUnconfirmedSshCommandTermination(error) ||
        error instanceof MiodFenceLostError ||
        error instanceof WslDistroNotRunningError
      ) {
        throw error
      }
      // Failed reads do not prove launch failure; stopping here could kill a healthy candidate.
      lastWaitError = error
      console.warn(`[miod] readiness wait failed; retrying: ${errorMessage(error)}`)
      await sleep(READINESS_RETRY_PAUSE_MS)
      continue
    }
    target.signal?.throwIfAborted()
    lastWaitError = undefined
    last = parseMiodReadinessWaitOutput(target.host, output)
    // An exited launch answers as the deadline would, so callers attach the same log tail.
    if (last.state !== 'pending' || miodLaunchExitedDuringWait(target.host, output)) {
      return last
    }
    await sleep(READINESS_RETRY_PAUSE_MS)
  }
  if (lastWaitError !== undefined) {
    throw lastWaitError
  }
  return last
}

/** The launcher writes its report before exiting nonzero, so a failed launch still names its cause. */
async function windowsLaunchReportOutput(
  target: MiodRemoteExecTarget,
  command: string
): Promise<string> {
  try {
    return await execMiodRemote(target, command)
  } catch (error) {
    // Without a report the command error carries the better diagnostic.
    if (isSshCommandExitError(error) && hasWindowsMiodLaunchReport(error.stdout)) {
      return error.stdout
    }
    throw error
  }
}
