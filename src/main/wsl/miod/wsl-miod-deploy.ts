import { refuseUninstalled } from './wsl-miod-install-refusal'
import type { WslHostDeferredUpdate } from '../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import type { WslMiodLaunch, WslMiodDeployOptions } from './wsl-miod-launch-contract'
/** D1/D2b/D8 reuse SSH installation, activation journals/fences and admission over wsl.exe. C5 pairs through the reported loopback port. */
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'

import { MIOD_MANAGED_REMOTE_PORT } from '../../../shared/remote-runtime/miod-lifecycle/miod-managed-runtime'
import type { ServeReadiness } from '../../server/serve-readiness'

import { recoverInterruptedMiodActivation } from '../../managed-server/activation/miod-activation-recovery'
import { readMiodActivationRecord } from '../../managed-server/activation/miod-activation-record-store'
import { materializeMiodArtifact } from '../../miod/artifact-slots/miod-artifact-materializer'
import type { MiodHostTransport } from '../../managed-server/install/miod-host-transport'
import { MIOD_ACTIVATION_POLICY_REFUSED_CODE } from '../../managed-server/activation/miod-installed-activation'
import { miodBoundPort } from '../../managed-server/lifecycle/miod-managed-bound-port'
import {
  isForceableMiodDeferral,
  managedMiodDeployPolicy,
  managedMiodSlot
} from '../../managed-server/lifecycle/miod-managed-runtime-context'
import { isWaitingMiodUpdateDeferral } from '../../managed-server/lifecycle/miod-managed-auto-update'
import { clearMiodUpdateFailedThisLaunch } from '../../managed-server/lifecycle/miod-managed-update-failure-memory'
import type { MiodUpdateIntent } from '../../managed-server/lifecycle/miod-managed-update-decision'
import type { MiodActivationRecord } from '../../managed-server/activation/miod-activation-record'
import { errorMessage } from '../../../shared/errors/error-message'
import { pruneWslMiodVersionsUntilClean } from './wsl-miod-version-gc-memo'
import { pruneSupersededMiodCandidates } from '../../managed-server/lifecycle/miod-managed-version-gc'
import { wakeAlreadyActiveMiod } from '../../managed-server/lifecycle/miod-already-active-wake'
import { MiodActiveReadinessError } from '../../managed-server/activation/miod-active-readiness'
import { WslDistroNotRunningError } from './wsl-miod-connection-errors'
import { deployMiod, type MiodDeployOptions } from '../../managed-server/install/miod-remote-deploy'
import { isWslMoveUnderwayOnHost } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-running-moves'
import { readLocalFullVersion } from '../../managed-server/install/remote-versioned-install'
import { createWslDistroHolder } from '../discovery/wsl-distro-holder'

import { defaultWslMiodEnvironmentId } from './wsl-miod-environment-id'
import { readWslDistroRegistryIdShared } from '../discovery/wsl-distro-registry-id'
import type { WslMiodHostTarget } from './wsl-miod-host-target'
import { createWslMiodHostTransport } from './wsl-miod-host-transport'
import { holdWslDistroWithContext } from './wsl-miod-held-context'
import { deployWslMiodWithOneFence } from './wsl-miod-one-fence-deploy'
import { removeFailedFreshWslMiodInstall } from './wsl-miod-failed-install-removal'
import { probeWslActiveMiod, readWslMiodPid, type WslMiodLaunchMode } from './wsl-miod-active-probe'
import { relaunchAsWslHost } from './wsl-miod-host-relaunch'
import { wslMiodConnectStateHints } from './wsl-miod-connect-state-snapshot'
import { readWslMiodIncumbent, type WslMiodIncumbent } from './wsl-miod-incumbent'
import { adoptUnrecordedWslMiod } from './wsl-miod-instance-adoption'
import {
  admitWslMiodLaunch,
  readRestoredWslMiodRecord,
  recordWslMiodUpdateFailure,
  wslMiodDeferralCode,
  wslMiodDeferralFailure
} from './wsl-miod-update-admission'
import { withOwnBuildLaunchEnv } from './wsl-miod-own-build-launch-env'
import { WSL_NODE_RUNTIME_DOWNLOAD_BUDGET } from '../execution/wsl-node-runtime-download-budget'

/** Until the persisted deployment record (C7) assigns one, the environment is keyed per distro. */
export { defaultWslMiodEnvironmentId }

export async function deployAndLaunchWslMiod(
  distro: string,
  options: WslMiodDeployOptions = {}
): Promise<WslMiodLaunch> {
  const name = distro.trim()
  if (!name) {
    throw new Error('A WSL distro name is required')
  }
  const target: WslMiodHostTarget = {
    kind: 'wsl',
    id: options.environmentId ?? defaultWslMiodEnvironmentId(name),
    distro: name,
    label: options.label ?? name
  }
  const conn = options.createTransport?.(target) ?? createWslMiodHostTransport({ target })
  try {
    return await launchOverTransport(name, target, conn, options)
  } finally {
    conn.dispose?.()
  }
}

async function launchOverTransport(
  name: string,
  target: WslMiodHostTarget,
  transport: MiodHostTransport,
  options: WslMiodDeployOptions
): Promise<WslMiodLaunch> {
  const { signal } = options
  let ownBuildVersion: string | null = null
  // Set by the serving probe; readyLaunch reads the pid itself for any other version.
  let probed: { fullVersion: string; pid: number | null } | null = null
  const conn = withOwnBuildLaunchEnv(transport, () => ownBuildVersion)
  // Acquire a holder before launch or WSL can idle-stop miod's distro.
  const holder = options.holder ?? createWslDistroHolder({ userDataPath: userDataPath() })
  // Read GUID alongside deploy; failure leaves the record without one.
  const distroId = (options.readRegistryId ?? readWslDistroRegistryIdShared)(name).catch(() => null)
  options.onStage?.('starting-distro')
  const first = await holdWslDistroWithContext(name, target, conn, holder, options)
  const { connectState, launchIdentity } = first
  let context = first.context
  const hints = wslMiodConnectStateHints(connectState, context.activationRecord)
  const slot = managedMiodSlot(context, MIOD_MANAGED_REMOTE_PORT, signal)
  const recovery = await recoverInterruptedMiodActivation(slot, connectState ?? undefined)
  if (recovery.outcome === 'pending' || recovery.outcome === 'refused') {
    throw new Error(recovery.reason)
  }
  if (recovery.outcome === 'recovered') {
    context = { ...context, activationRecord: await readMiodActivationRecord(slot) }
  }
  // Adopt unrecorded miod before deploy/wake or its instance lock blocks launch.
  const adoption = await adoptUnrecordedWslMiod(
    slot,
    context.activationRecord,
    undefined,
    hints.instanceLock(context.activationRecord)
  )
  if (adoption.outcome === 'adopted') {
    context = { ...context, activationRecord: adoption.record }
  }
  await refuseUninstalled(name, options, holder, launchIdentity, context)
  options.onStage?.('installing-server')
  const localMiodDir = await materializeMiodArtifact(context.serverTarget, {
    signal,
    trustVerificationRecord: true,
    ...(options.templateDir ? { templateDir: options.templateDir } : {})
  })
  const appVersion = getAppEnvironment().getVersion()
  const candidateVersion = await readLocalFullVersion(localMiodDir)
  ownBuildVersion = candidateVersion
  const failureHost = { kind: 'wsl', id: target.id } as const
  const intent = options.intent ?? 'connect'
  const admit = (record: MiodActivationRecord, admitIntent: MiodUpdateIntent) =>
    admitWslMiodLaunch(
      {
        slot,
        record,
        candidateVersion,
        appVersion,
        host: failureHost,
        intent: admitIntent,
        moveRunning: isWslMoveUnderwayOnHost(userDataPath(), name)
      },
      name,
      readyLaunch
    )
  const admitted = await admit(context.activationRecord, intent)
  if ('outcome' in admitted) {
    return admitted
  }
  context = { ...context, activationRecord: admitted }
  const incumbentVersion = context.activationRecord.active
  // Only version changes need incumbent census; same-version connects deploy as no-ops.
  const incumbent: WslMiodIncumbent | null =
    incumbentVersion && incumbentVersion !== candidateVersion
      ? await (options.readIncumbent ?? readWslMiodIncumbent)({
          context,
          slot,
          paired: options.pairedOffer ?? null
        })
      : null
  const deployOnce = (extra: Partial<MiodDeployOptions>) =>
    deployMiod({
      ...slot,
      conn,
      localMiodDir,
      target: context.serverTarget,
      ...managedMiodDeployPolicy(context, appVersion, intent, options.pastUncountedTerminals),
      ...(incumbent
        ? {
            census: incumbent.census,
            recountCensus: incumbent.recount,
            releaseIncumbentAdmission: incumbent.releaseAdmission
          }
        : {}),
      // Only a confirmed Update anyway passes an uncounted census; plain Force defers it back to that confirm.
      force: options.pastUncountedTerminals ? true : intent === 'force' && 'live-terminals',
      appVersion,
      recordedNodeRuntimeProbe: true,
      localWslHost: true,
      nodeRuntimeDownload: WSL_NODE_RUNTIME_DOWNLOAD_BUDGET,
      onInstallLockWait: options.onInstallLockWait,
      ...extra
    }).catch((error: unknown) => {
      if (!signal?.aborted) {
        recordWslMiodUpdateFailure(failureHost, incumbentVersion, {
          code: 'miod_update_failed',
          reason: errorMessage(error)
        })
      }
      throw error
    })
  const { deployed, woken } = await deployWslMiodWithOneFence(
    slot,
    deployOnce,
    hints.deployPreRead(context.activationRecord)
  )
  if (deployed.outcome === 'installed-not-activated') {
    await removeFailedFreshWslMiodInstall(slot, deployed)
    const failure = wslMiodDeferralFailure(deployed)
    recordWslMiodUpdateFailure(failureHost, incumbentVersion, failure)
    const restored =
      incumbentVersion && failure ? await readRestoredWslMiodRecord(slot, incumbentVersion) : null
    if (restored) {
      // After rollback proof, serve the restored incumbent on this connect too.
      const retried = await admit(restored, 'connect')
      if ('outcome' in retried) {
        return retried
      }
    }
    const deferredUpdate: WslHostDeferredUpdate = {
      candidateVersion: deployed.fullVersion,
      code: await wslMiodDeferralCode(slot, deployed, appVersion),
      reason: deployed.reason,
      incumbentVersion,
      forceable:
        isForceableMiodDeferral(deployed) || deployed.code === MIOD_ACTIVATION_POLICY_REFUSED_CODE
    }
    // Live-terminal deferrals keep the incumbent serving until Update/Force.
    if (
      incumbentVersion &&
      incumbent?.readiness &&
      isWaitingMiodUpdateDeferral(deployed.code) &&
      // Another client may have activated since census; refuse stale incumbent assumptions.
      (await readMiodActivationRecord(slot)).active === incumbentVersion
    ) {
      const serving = {
        fullVersion: incumbentVersion,
        readiness: incumbent.readiness
      }
      await pruneSupersededMiodCandidates(slot, context.serverTarget, deployed.fullVersion)
      return { ...(await readyLaunch(serving)), deferredUpdate }
    }
    return { outcome: 'deferred', distro: name, ...deferredUpdate }
  }
  clearMiodUpdateFailedThisLaunch(failureHost)
  options.onStage?.('connecting')
  // A holder, not a let: control flow would not see the probe closure set it.
  const launch: { mode: WslMiodLaunchMode } = { mode: 'unknown' }
  const probe = async () => {
    const answer = await probeWslActiveMiod(context, localMiodDir, deployed.fullVersion, signal)
    probed = { fullVersion: deployed.fullVersion, pid: answer.pid }
    launch.mode = answer.launch
    return answer.readiness
  }
  let notWslHost: WslHostDeferredUpdate | null = null
  let readiness: ServeReadiness
  if (deployed.outcome === 'already-active') {
    // A stopped distro ended the active slot with it; the one-fence deploy already woke it.
    await (woken ? null : wakeAlreadyActiveMiod(slot))
    // Why once more: on a distro still booting, the miod the wake saw serving can exit before
    // the probe; that is a stopped slot to start, not a failed connect.
    readiness = await probe().catch(async (error: unknown) => {
      if (!(error instanceof MiodActiveReadinessError) || error.verdict !== 'exited') {
        throw error
      }
      // A `wsl --shutdown` during a no-boot connect must not be undone by this second wake.
      if (options.requireRunning && !(await options.requireRunning())) {
        throw new WslDistroNotRunningError(name)
      }
      await wakeAlreadyActiveMiod(slot)
      return probe()
    })
    // Started without the WSL host marker (#43632): restart it as one when no terminal or chat runs.
    if (launch.mode === 'other') {
      const relaunch = await relaunchAsWslHost({
        environmentId: target.id,
        context,
        slot,
        fullVersion: deployed.fullVersion,
        paired: options.pairedOffer ?? null,
        moveRunning: isWslMoveUnderwayOnHost(userDataPath(), name),
        readIncumbent: options.readIncumbent,
        reprobe: async () => ({ readiness: await probe(), launch: launch.mode })
      })
      if (!relaunch.ready) {
        return { outcome: 'deferred', distro: name, ...relaunch.deferredUpdate }
      }
      readiness = relaunch.readiness ?? readiness
      notWslHost = relaunch.deferredUpdate
    }
  } else {
    readiness = await probe()
  }
  await pruneWslMiodVersionsUntilClean(target.id, {
    slot,
    serverTarget: context.serverTarget,
    activeVersion: deployed.fullVersion,
    readiness
  })
  const ready = await readyLaunch({ fullVersion: deployed.fullVersion, readiness })
  return notWslHost ? { ...ready, deferredUpdate: notWslHost } : ready

  async function readyLaunch(serving: {
    fullVersion: string
    readiness: ServeReadiness
  }): Promise<Extract<WslMiodLaunch, { outcome: 'ready' }>> {
    // The serving probe already read it; an admission that serves an incumbent did not.
    const pid =
      probed?.fullVersion === serving.fullVersion
        ? probed.pid
        : await readWslMiodPid(context, serving.fullVersion, signal)
    return {
      outcome: 'ready',
      distro: name,
      distroId: await distroId,
      port: miodBoundPort(serving.readiness) ?? MIOD_MANAGED_REMOTE_PORT,
      fullVersion: serving.fullVersion,
      pid,
      readiness: serving.readiness,
      ...launchIdentity,
      ...(adoption.outcome === 'adopted'
        ? { adoptedInstance: { version: adoption.version, pid: adoption.pid } }
        : {})
    }
  }
}

function userDataPath(): string {
  return getAppEnvironment().getPath('userData')
}
