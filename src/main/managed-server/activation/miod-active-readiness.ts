import { evaluateMiodActivation, type MiodActivationExpectation } from './miod-activation-gate'
import {
  miodLivenessProbeCommand,
  parseMiodLiveness,
  type MiodLaunchSpec,
  type MiodReadinessParse
} from '../install/miod-remote-launch'
import {
  execMiodRemote,
  launchMiodAndAwaitReadiness,
  type MiodRemoteExecTarget
} from '../install/miod-remote-runtime-control'
import {
  parseMiodReadinessWaitOutput,
  readMiodReadinessNowCommand
} from '../install/miod-remote-readiness-wait'
import type { ServeReadiness } from '../../server/serve-readiness'
import { withMiodLogTail } from '../install/miod-remote-log-tail'
import type { RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'

type MiodReadinessFailureVerdict = 'exited' | 'unverifiable' | 'rejected'

export class MiodActiveReadinessError extends Error {
  constructor(
    readonly verdict: MiodReadinessFailureVerdict,
    message: string
  ) {
    super(message)
    this.name = 'MiodActiveReadinessError'
  }
}

/** A launched miod that did not publish acceptable readiness; inspection failures stay the base error. */
export class MiodLaunchReadinessError extends MiodActiveReadinessError {
  constructor(
    verdict: MiodReadinessFailureVerdict,
    message: string,
    /** A setup deferral code, when the host proved why the launch failed. */
    readonly code?: string
  ) {
    super(verdict, message)
    this.name = 'MiodLaunchReadinessError'
  }
}

function gatedReadiness(
  parsed: MiodReadinessParse,
  expectation: MiodActivationExpectation,
  label: string
): ServeReadiness {
  const readiness = parsed.state === 'ready' ? parsed.readiness : null
  const verdict = evaluateMiodActivation(readiness, expectation)
  if (verdict.decision === 'reject') {
    throw new MiodActiveReadinessError(
      'rejected',
      `${label} failed its readiness check: ${verdict.reason}`
    )
  }
  if (!readiness) {
    throw new MiodActiveReadinessError(
      'rejected',
      `${label} passed activation without a readiness payload.`
    )
  }
  const coverage = miodDaemonCoverageRefusal(readiness)
  if (coverage) {
    throw new MiodActiveReadinessError('rejected', `${label} ${coverage}`)
  }
  return readiness
}

/** Require PTY self-test coverage, or handshake on platforms that cannot spawn-probe. Older slots without coverage metadata retain the identity-only gate. */
function miodDaemonCoverageRefusal(readiness: ServeReadiness): string | null {
  const health = readiness.health
  const coverage = health?.terminalDaemon?.selfTest?.coverage
  if (!health || coverage === undefined || coverage === 'pty-spawn') {
    return null
  }
  if (coverage === 'handshake' && health.platform === 'win32') {
    return null
  }
  return (
    `reported terminal-daemon coverage '${String(coverage)}', which does not prove a PTY can ` +
    `be created on ${health.platform}.`
  )
}

export async function probeActiveMiodReadiness(
  target: MiodRemoteExecTarget & { remoteInstallDir: string },
  expectation: MiodActivationExpectation
): Promise<ServeReadiness> {
  assertActiveMiodLive(
    await execMiodRemote(target, miodLivenessProbeCommand(target.host, target.remoteInstallDir)),
    expectation
  )
  return activeMiodReadinessFromOutput(
    target.host,
    await execMiodRemote(target, readMiodReadinessNowCommand(target.host, target.remoteInstallDir)),
    expectation
  )
}

/** Throws unless the liveness probe's answer proves the active slot's process is running. */
export function assertActiveMiodLive(
  livenessOutput: string,
  expectation: MiodActivationExpectation
): void {
  const liveness = parseMiodLiveness(livenessOutput)
  if (liveness === 'DEAD') {
    throw new MiodActiveReadinessError(
      'exited',
      `miod ${expectation.fullVersion} is recorded active but its process has exited.`
    )
  }
  if (liveness === 'NEVER_LAUNCHED') {
    throw new MiodActiveReadinessError(
      'exited',
      `miod ${expectation.fullVersion} is recorded active but was never started from its install directory.`
    )
  }
  if (liveness !== 'LIVE') {
    throw new MiodActiveReadinessError(
      'unverifiable',
      `miod ${expectation.fullVersion} process state is unverifiable.`
    )
  }
}

export function activeMiodReadinessFromOutput(
  host: RemoteHostPlatform,
  readinessOutput: string,
  expectation: MiodActivationExpectation
): ServeReadiness {
  return gatedReadiness(
    parseMiodReadinessWaitOutput(host, readinessOutput),
    expectation,
    'The active miod'
  )
}

/** Accept recovery/rollback launches only when they prove the expected build. */
export async function launchMiodSlotAndAwaitReadiness(
  target: MiodRemoteExecTarget & {
    readinessTimeoutMs?: number
    sleep?: (ms: number) => Promise<void>
  },
  spec: MiodLaunchSpec,
  expectation: MiodActivationExpectation
): Promise<ServeReadiness> {
  const parsed = await launchMiodAndAwaitReadiness(target, spec)
  try {
    return gatedReadiness(parsed, expectation, `miod ${spec.fullVersion}`)
  } catch (error) {
    if (!(error instanceof MiodActiveReadinessError)) {
      throw error
    }
    const message = await withMiodLogTail(target, spec.remoteInstallDir, error.message)
    throw new MiodLaunchReadinessError(error.verdict, message)
  }
}
