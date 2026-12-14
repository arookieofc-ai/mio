/** Only positive host evidence proves slot exit. Unanswered probes stay unverifiable and never authorize starting a second slot. */
import type { ServeReadiness } from '../../server/serve-readiness'
import type { MiodActivationExpectation } from './miod-activation-gate'
import { MIOD_INSTALL_MODEL } from '../install/remote-install-model'
import { computeRemoteInstallDir } from '../install/remote-versioned-install'
import { readRemoteMiodBuildHash } from '../install/miod-remote-build-hash'
import {
  launchMiodSlotAndAwaitReadiness,
  MiodActiveReadinessError,
  MiodLaunchReadinessError,
  probeActiveMiodReadiness
} from './miod-active-readiness'
import {
  miodLivenessProbeCommand,
  miodLivenessProvenExited,
  parseMiodLiveness,
  type MiodLiveness
} from '../install/miod-remote-launch'
import {
  parseMiodStopOutcome,
  stopMiodCommand,
  type MiodStopOutcome
} from '../install/miod-remote-process-control'
import { execMiodRemote, type MiodRemoteExecTarget } from '../install/miod-remote-runtime-control'
import { miodActivationTransactionRoot } from './miod-activation-transaction'
import { heldDataRootPidFromMiodLog } from '../../../shared/remote-runtime/miod-lifecycle/miod-startup-failure'
import {
  initialMiodActivationAdmissionCommand,
  parseInitialMiodActivationAdmission,
  type MiodInitialActivationAdmission
} from './miod-initial-activation-admission'

export const MIOD_SLOT_STOP_WAIT_SECONDS = 20

export type MiodSlotOptions = MiodRemoteExecTarget & {
  remoteHome: string
  /** Host Node for legacy slots only; a slot's own runtime marker wins. */
  nodePath: string
  userDataDir: string
  bindHost: string
  port: number
  readinessTimeoutMs?: number
  sleep?: (ms: number) => Promise<void>
}

export type MiodSlotIdentity = { version: string; remoteDir: string; buildHash: string }

function expectation(identity: MiodSlotIdentity): MiodActivationExpectation {
  return { buildHash: identity.buildHash, fullVersion: identity.version }
}

export function miodSlotDir(options: MiodSlotOptions, version: string): string {
  return computeRemoteInstallDir(MIOD_INSTALL_MODEL, options.remoteHome, version)
}

/** Hash installed bytes so readiness must prove the same build. */
export async function resolveMiodSlotIdentity(
  options: MiodSlotOptions,
  version: string
): Promise<MiodSlotIdentity> {
  const remoteDir = miodSlotDir(options, version)
  return { version, remoteDir, buildHash: await readRemoteMiodBuildHash(options, remoteDir) }
}

export function launchMiodSlot(
  options: MiodSlotOptions,
  identity: MiodSlotIdentity
): Promise<ServeReadiness> {
  return launchMiodSlotAndAwaitReadiness(
    options,
    {
      remoteInstallDir: identity.remoteDir,
      nodePath: options.nodePath,
      fullVersion: identity.version,
      userDataDir: options.userDataDir,
      bindHost: options.bindHost,
      port: options.port,
      // Every SSH launch is client-managed, so every one may idle out and be woken on connect.
      activationRoot: miodActivationTransactionRoot(options.host, options.remoteHome)
    },
    expectation(identity)
  )
}

/** Proves the slot serves, starting it only on proven exit. */
export async function ensureMiodSlotServing(
  options: MiodSlotOptions,
  identity: MiodSlotIdentity
): Promise<ServeReadiness> {
  const liveness = parseMiodLiveness(
    await execMiodRemote(options, miodLivenessProbeCommand(options.host, identity.remoteDir))
  )
  if (liveness === 'LIVE') {
    return probeActiveMiodReadiness(
      { ...options, remoteInstallDir: identity.remoteDir },
      expectation(identity)
    )
  }
  if (!miodLivenessProvenExited(liveness)) {
    throw new MiodActiveReadinessError(
      'unverifiable',
      `miod ${identity.version} process state is unverifiable.`
    )
  }
  try {
    return await launchMiodSlot(options, identity)
  } catch (error) {
    throw await withHeldDataRootCode(options, identity, error)
  }
}

/** miod refused the data root to a live owner that still holds it, so retrying cannot succeed. Usually one this app didn't start; an orphan of ours is stopped the same way. */
async function withHeldDataRootCode(
  options: MiodSlotOptions,
  identity: MiodSlotIdentity,
  error: unknown
): Promise<unknown> {
  if (!(error instanceof MiodLaunchReadinessError)) {
    return error
  }
  const pid = heldDataRootPidFromMiodLog(error.message)
  if (!pid) {
    return error
  }
  try {
    // miod.log is append-only, so the refusal may predate this launch; the owner it named must still be live.
    const admission = await dataRootOwnerAdmission(options, identity.remoteDir)
    if (admission.decision !== 'defer' || admission.livePid !== pid) {
      return error
    }
    return new MiodLaunchReadinessError(error.verdict, error.message, admission.code)
  } catch {
    return error
  }
}

/** `justLaunched` only for a slot this run started; otherwise the readiness PID must agree. */
export async function stopMiodSlot(
  options: MiodSlotOptions,
  remoteDir: string,
  justLaunched: boolean
): Promise<MiodStopOutcome> {
  return parseMiodStopOutcome(
    await execMiodRemote(
      options,
      stopMiodCommand(
        options.host,
        remoteDir,
        justLaunched
          ? { waitSeconds: MIOD_SLOT_STOP_WAIT_SECONDS, justLaunched: true }
          : { waitSeconds: MIOD_SLOT_STOP_WAIT_SECONDS, nodePath: options.nodePath }
      )
    )
  )
}

type MiodSlotQuiescence = 'exited' | 'other-slot-serving'

/** Prove candidate exit before replacing state and rule out another running slot, unless it already serves. Missing PID files prove nothing: SSH may drop after nohup but before $! is recorded, so inspect data-root ownership. */
export async function quiesceInterruptedMiodSlot(
  options: MiodSlotOptions,
  /** `null` when nothing was launched, so only `otherSlot` needs ruling out. */
  version: string | null,
  otherSlot: MiodSlotIdentity | null
): Promise<MiodSlotQuiescence> {
  const remoteDir = version === null ? null : miodSlotDir(options, version)
  const stopped =
    remoteDir === null ? 'already-exited' : await stopMiodSlot(options, remoteDir, false)
  let exited = stopped === 'stopped' || stopped === 'already-exited'
  if ((stopped === 'unknown' || stopped === 'unconfirmed') && remoteDir !== null) {
    // No verified answer, e.g. the slot died before readiness; liveness decides.
    exited = miodLivenessProvenExited(await slotLiveness(options, remoteDir))
  }
  if (otherSlot) {
    const other = await slotLiveness(options, otherSlot.remoteDir)
    if (other === 'LIVE' && (exited || stopped === 'no-pid')) {
      // The serving slot holds the instance lock, so a PID-less launch cannot own the state.
      await probeActiveMiodReadiness(
        { ...options, remoteInstallDir: otherSlot.remoteDir },
        expectation(otherSlot)
      )
      return 'other-slot-serving'
    }
    if (!miodLivenessProvenExited(other)) {
      throw new MiodActiveReadinessError(
        'unverifiable',
        `miod ${version ?? 'candidate'} (${stopped}) and ${otherSlot.version} (${other}) cannot both be ` +
          'ruled out as owners of the shared state; it was not replaced.'
      )
    }
  }
  if (!exited && stopped === 'no-pid' && remoteDir !== null) {
    exited = (await dataRootOwnerAdmission(options, remoteDir)).decision === 'proceed'
  }
  if (!exited) {
    throw new MiodActiveReadinessError(
      'unverifiable',
      `miod ${version ?? 'candidate'} could not be confirmed stopped (${stopped}); replacing its state would be unsafe.`
    )
  }
  return 'exited'
}

async function dataRootOwnerAdmission(
  options: MiodSlotOptions,
  remoteDir: string
): Promise<MiodInitialActivationAdmission> {
  return parseInitialMiodActivationAdmission(
    await execMiodRemote(
      options,
      initialMiodActivationAdmissionCommand(
        options.host,
        options.userDataDir,
        remoteDir,
        options.nodePath
      )
    )
  )
}

export async function slotLiveness(
  options: MiodSlotOptions,
  remoteDir: string
): Promise<MiodLiveness> {
  return parseMiodLiveness(
    await execMiodRemote(options, miodLivenessProbeCommand(options.host, remoteDir))
  )
}
