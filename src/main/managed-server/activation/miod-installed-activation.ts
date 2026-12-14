/** Journal durably before mutation so interrupted deploys can finish or recover. Release the fence only once the host is provably settled on one slot. */
import { miodRemoteBaseDir } from '../install/miod-remote-windows-node'
import { randomUUID } from 'node:crypto'
import type { MiodDeployOptions, MiodDeployResult } from '../install/miod-remote-deploy'
import { isUnconfirmedSshCommandTermination } from '../../ssh/remote-exec/remote-exec-command'
import { withActivatedVersion, type MiodStateSnapshot } from './miod-activation-record'
import { readMiodActivationRecord, writeMiodActivationRecord } from './miod-activation-record-store'
import { launchAndJudgeMiodSlot } from './miod-candidate-launch-verdict'
import { recountLostInProcessCount } from './miod-update-plan'
import {
  asksCandidateForLiveDaemons,
  censusForLockedRecord,
  countedLockedRecord,
  miodUpdatePlanner,
  type MiodUpdatePlan
} from './miod-activation-census'
import { runFencedStop } from './miod-fenced-stop'
import { MIOD_LOG_FILENAME } from '../install/miod-remote-host-support'
import { miodSnapshotFailureReason } from '../host-state/miod-state-snapshot-space'
import {
  MIOD_SNAPSHOT_SPACE_INSUFFICIENT_CODE,
  miodSnapshotRoomRefusal,
  miodSnapshotsRoot
} from '../host-state/miod-snapshot-room'
import {
  captureMiodStateSnapshotCommand,
  miodSnapshotDirName,
  parseMiodSnapshotCapture
} from '../host-state/miod-state-snapshot'
import { joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'
import { computeLocalMiodBuildHash } from '../install/miod-local-build-hash'
import { preflightMiodCandidate } from './miod-candidate-preflight'
import type { MiodActivationLockControl } from './miod-activation-lock'
import type { MiodActivateTransaction } from './miod-activation-transaction'
import {
  createMiodActivationTransaction,
  withMiodActivationCandidateReady,
  withMiodActivationIncumbentStopped,
  withMiodActivationSnapshot
} from './miod-activation-transaction-transitions'
import { writeMiodActivationTransaction } from './miod-activation-transaction-store'
import { execMiodRemoteOr, withoutAbortSignal } from '../install/miod-remote-runtime-control'
import { execMiodStateMutationOr } from '../host-state/miod-state-mutation-exec'
import {
  initialMiodActivationAdmissionCommand,
  parseInitialMiodActivationAdmission
} from './miod-initial-activation-admission'
import { miodSlotDir, resolveMiodSlotIdentity, type MiodSlotIdentity } from './miod-recovery-slot'
import { miodSnapshotPath } from './miod-incumbent-recovery'
import {
  restartAfterSnapshotFailure,
  restoreAfterRejectedCandidate,
  stopTransactionIncumbent
} from './miod-transaction-incumbent'
import { withMiodLogTail } from '../install/miod-remote-log-tail'
import { miodCandidateLaunchFailureCode } from '../../miod/diagnostics/miod-host-unavailable'
import { errorMessage } from '../../../shared/errors/error-message'

type Outcome = Extract<MiodDeployResult, { outcome: 'installed-not-activated' }>

export const MIOD_ACTIVATION_POLICY_REFUSED_CODE = 'miod_activation_policy_refused'

export async function activateInstalledMiod(
  options: MiodDeployOptions & { localMiodDir: string },
  fullVersion: string,
  remoteDir: string,
  lock: MiodActivationLockControl
): Promise<MiodDeployResult> {
  const now = options.now ?? ((): Date => new Date())
  const notActivated = (
    code: string,
    reason: string,
    extra: { startCheckFailed?: true; forceable?: true } = {}
  ): Outcome => ({ outcome: 'installed-not-activated', fullVersion, code, reason, ...extra })
  const deferred = (defer: Extract<MiodUpdatePlan, { action: 'defer' }>): Outcome =>
    notActivated(defer.code, defer.reason, defer.forceable ? { forceable: true } : {})
  const record = await readMiodActivationRecord(options)
  const planFor = miodUpdatePlanner(record, fullVersion, options.force)
  const census = censusForLockedRecord(options, record)
  let plan = planFor(census)
  if (plan.action === 'noop') {
    return { outcome: 'already-active', fullVersion }
  }
  const refusal = options.admitRecord?.(record, fullVersion)
  if (refusal) {
    return notActivated(MIOD_ACTIVATION_POLICY_REFUSED_CODE, refusal)
  }
  // Read the candidate's identity before any stop: a bundle without the Node launcher
  // (e.g. a standalone Bun build) must refuse here, while the incumbent still serves.
  let candidateBuildHash: string
  try {
    candidateBuildHash = computeLocalMiodBuildHash(options.localMiodDir)
  } catch (error) {
    return notActivated(
      'miod_candidate_identity_unreadable',
      `The ${fullVersion} bundle at ${options.localMiodDir} has no readable launcher to prove ` +
        `which build a launch serves: ${errorMessage(error)} Nothing was stopped.`,
      { startCheckFailed: true }
    )
  }
  const asksCandidate = asksCandidateForLiveDaemons(census, options.force)
  if (
    plan.action === 'defer' &&
    !(asksCandidate && plan.code === 'miod_update_daemon_protocol_unverifiable')
  ) {
    return deferred(plan)
  }
  const preflight = await preflightMiodCandidate(
    { ...options, remoteInstallDir: remoteDir, fullVersion },
    asksCandidate
  )
  if ('failure' in preflight) {
    return notActivated(preflight.code, preflight.failure, { startCheckFailed: true })
  }
  const { hostDaemonProtocols } = preflight
  plan = planFor(census, hostDaemonProtocols)
  if (plan.action === 'defer') {
    return deferred(plan)
  }

  let incumbent: MiodSlotIdentity | null = null
  if (record.active) {
    try {
      incumbent = await resolveMiodSlotIdentity(options, record.active)
    } catch (error) {
      if (isUnconfirmedSshCommandTermination(error)) {
        throw error
      }
      return notActivated(
        'miod_incumbent_identity_unverifiable',
        `The active miod ${record.active} build identity could not be verified before ` +
          `stopping it: ${errorMessage(error)} Nothing was stopped.`
      )
    }
  } else {
    const admission = parseInitialMiodActivationAdmission(
      await execMiodRemoteOr(
        options,
        initialMiodActivationAdmissionCommand(
          options.host,
          options.userDataDir,
          remoteDir,
          options.nodePath
        )
      )
    )
    if (admission.decision === 'defer') {
      return notActivated(admission.code, admission.reason)
    }
  }

  // Scan snapshot room before recount so slow scans cannot outdate stop admission.
  const roomless = await miodSnapshotRoomRefusal(options, record, fullVersion)
  if (roomless) {
    return notActivated(MIOD_SNAPSHOT_SPACE_INSUFFICIENT_CODE, roomless)
  }

  const startedAt = now()
  let transaction: MiodActivateTransaction = createMiodActivationTransaction({
    transactionId: randomUUID(),
    candidateVersion: fullVersion,
    appVersion: options.appVersion,
    recordBefore: record,
    snapshotDirName: miodSnapshotDirName(fullVersion, startedAt.getTime()),
    now: startedAt
  })
  const beginMutating = (): void => {
    lock.retainOnError()
    // After mutation starts, cancellation would strand a stopped host; finish or roll back.
    options = withoutAbortSignal(options)
  }
  if (incumbent) {
    // Recount immediately before stop; the initial census may predate a long upload.
    const fenced = await runFencedStop({
      recountCensus: () =>
        countedLockedRecord(options, record)
          ? options.recountCensus()
          : Promise.reject(new Error('not the incumbent this update counted')),
      releaseIncumbentAdmission: options.releaseIncumbentAdmission,
      now: () => now().getTime(),
      refuse: (recounted) => {
        const plan =
          recountLostInProcessCount(census, recounted) ?? planFor(recounted, hostDaemonProtocols)
        return plan.action === 'defer' ? deferred(plan) : null
      },
      prepare: () => writeMiodActivationTransaction(options, transaction),
      stale: () =>
        notActivated(
          'miod_update_terminal_census_unavailable',
          'The terminal count went stale before the current server could be stopped, so nothing ' +
            'was stopped. Mio will try the update again.'
        ),
      stop: () => {
        beginMutating()
        return stopTransactionIncumbent(options, incumbent, lock)
      },
      stopMayHaveBeenSent: (unstopped) => unstopped === null || unstopped.stopMayBeUnderway
    })
    if ('refused' in fenced) {
      return fenced.refused
    }
    if (fenced.stopped) {
      return notActivated(
        'miod_outgoing_stop_incomplete',
        `${fenced.stopped.reason} No snapshot was taken and the candidate was not started. Mio ` +
          'requires matching runtime readiness before signaling an incumbent and confirmed exit ' +
          'before snapshotting.'
      )
    }
  } else {
    await writeMiodActivationTransaction(options, transaction)
    beginMutating()
  }
  transaction = withMiodActivationIncumbentStopped(transaction, now())
  await writeMiodActivationTransaction(options, transaction)

  // Wait for confirmed exit before snapshotting; a live SQLite WAL is not a backup boundary.
  const snapshotDir = miodSnapshotPath(options, transaction.snapshot.dirName)
  const captureOutput = await execMiodStateMutationOr(
    options,
    captureMiodStateSnapshotCommand(
      options.host,
      options.userDataDir,
      snapshotDir,
      miodRemoteBaseDir(options.host, options.remoteHome),
      {
        snapshotsRoot: miodSnapshotsRoot(options),
        keep: [transaction.snapshot.dirName, ...(record.snapshot ? [record.snapshot.dirName] : [])]
      }
    ),
    'FAILED'
  )
  const capture = parseMiodSnapshotCapture(captureOutput)
  if (capture === 'failed') {
    const reason = miodSnapshotFailureReason(captureOutput)
    const restarted = incumbent
      ? ` The incumbent was stopped before snapshotting; ${await restartAfterSnapshotFailure(options, incumbent, lock)}`
      : ''
    throw new Error(
      `Could not snapshot ${options.userDataDir} before activating ${fullVersion}` +
        `${reason ? `: ${reason}` : ''}. Mio's persisted state carries no schema version, so ` +
        'without a snapshot a rollback has no way back. Refusing to activate. Fix what stops ' +
        `the copy (often a full disk or quota on ${miodRemoteBaseDir(options.host, options.remoteHome)}), ` +
        `then reconnect.${restarted}`
    )
  }
  const snapshot: MiodStateSnapshot | null =
    capture === 'captured'
      ? {
          dirName: transaction.snapshot.dirName,
          takenBeforeVersion: fullVersion,
          readableByVersion: record.active,
          takenAt: startedAt.toISOString()
        }
      : null
  transaction = withMiodActivationSnapshot(transaction, capture, now())
  await writeMiodActivationTransaction(options, transaction)

  const { verdict, launchError } = await launchAndJudgeMiodSlot(options, {
    remoteInstallDir: remoteDir,
    fullVersion,
    buildHash: candidateBuildHash
  })
  if (verdict.decision === 'reject') {
    const [code, reason] =
      launchError === undefined
        ? [verdict.code, verdict.reason]
        : [
            miodCandidateLaunchFailureCode(launchError),
            `The candidate failed while starting: ${errorMessage(launchError)}`
          ]
    const restored = await restoreAfterRejectedCandidate(options, lock, {
      launchedDir: miodSlotDir(options, transaction.candidateVersion),
      launchedVersion: transaction.candidateVersion,
      transactionStartedAt: transaction.startedAt,
      incumbent,
      restoreState: transaction.snapshot
    })
    const located =
      `${reason} Candidate stderr is at ` +
      `${joinRemotePath(options.host, remoteDir, MIOD_LOG_FILENAME)}. ${restored}`
    return notActivated(code, await withMiodLogTail(options, remoteDir, located), {
      startCheckFailed: true
    })
  }

  const recordAfter = withActivatedVersion(record, fullVersion, snapshot, now(), options.appVersion)
  transaction = withMiodActivationCandidateReady(transaction, recordAfter, now())
  await writeMiodActivationTransaction(options, transaction)
  await writeMiodActivationRecord(options, recordAfter)
  return { outcome: 'installed-and-activated', fullVersion, verdict }
}
