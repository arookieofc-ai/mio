import { randomUUID } from 'node:crypto'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { assertRuntimeEnvironmentNotReconciling } from '../../../shared/remote-runtime/host-catalog/runtime-environment-reconciliation-record'
import { findCollidingEnvironmentName } from '../../../shared/remote-runtime/host-catalog/runtime-environment-name-collision'
import { getRuntimeSshAccess } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { addManagedMiodEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-managed-miod-store'
import { listEnvironments } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { MIOD_MANAGED_REMOTE_PORT } from '../../../shared/remote-runtime/miod-lifecycle/miod-managed-runtime'
import {
  getManagedMiodClaimEnvironmentIds,
  getManagedMiodFenceEnvironmentId
} from '../../../shared/remote-runtime/ssh/managed-miod-ssh-owner'
import type {
  SshManagedServerStatus,
  SshTarget
} from '../../../shared/remote-runtime/ssh/ssh-types'
import { runTargetLifecycle } from '../../ipc/ssh/ssh-target-lifecycle-queue'
import { clearRuntimeEnvironmentManualDisconnect } from '../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { materializeMiodArtifact } from '../../miod/artifact-slots/miod-artifact-materializer'
import {
  MiodArtifactsUnavailableError,
  MiodHostUnsupportedError
} from '../../miod/diagnostics/miod-host-unavailable'
import { getProfileUserDataPath } from '../../mio-profiles/profile-storage-paths'
import type { SshConnection } from '../../ssh/connection/ssh-connection'
import { holdWslForSshUpgrade } from '../../wsl/execution/wsl-ssh-upgrade-hold'
import { recoverInterruptedMiodActivation } from '../activation/miod-activation-recovery'
import { MiodLaunchReadinessError } from '../activation/miod-active-readiness'
import { readMiodActivationRecord } from '../activation/miod-activation-record-store'
import {
  adoptRunningMiodVersion,
  type MiodRunningAdoption
} from '../activation/miod-running-version-adoption'
import { resolveMiodRemoteContext } from '../install/miod-remote-context'
import { deployMiod } from '../install/miod-remote-deploy'
import { readLocalFullVersion } from '../install/remote-versioned-install'
import { wakeAlreadyActiveMiod } from './miod-already-active-wake'
import {
  managedMiodDeployPolicy,
  managedMiodSlot,
  probeManagedMiodReadiness,
  requireManagedMiodInfrastructure
} from './miod-managed-runtime-context'
import {
  closeMiodManagedTunnel,
  ensureMiodManagedTunnel,
  startMiodManagedTunnel
} from './miod-managed-tunnel'
import { deployedMiodTunnelChecks } from './miod-managed-tunnel-identity'
import { tunneledMiodPairingCode } from './miod-tunneled-pairing'
import { trackSshSetup, type ReportSetup } from './miod-ssh-setup-progress'
import type { MiodHostTransport } from '../install/miod-host-transport'
import { RemoteInstallLockBusyError } from '../install/remote-install-lock'

export async function assertSshMiodRemovable(target: SshTarget | null | undefined): Promise<void> {
  const ids = target ? getManagedMiodClaimEnvironmentIds(target) : []
  if (ids.length > 0) {
    const environments = await listEnvironments(getProfileUserDataPath())
    if (environments.some((environment) => ids.includes(environment.id))) {
      throw new Error('Stop or forget this host’s Mio Server before removing the SSH host.')
    }
  }
}

export async function connectSshMiod(
  target: SshTarget,
  connection: SshConnection,
  signal: AbortSignal,
  report: ReportSetup,
  deployServer: boolean
): Promise<SshManagedServerStatus | null> {
  const setup = trackSshSetup(connection, signal, report)
  try {
    return await runTargetLifecycle(target.id, () =>
      provisionServer(target, connection, setup.transport, setup.signal, report, deployServer)
    )
  } catch (error) {
    signal.throwIfAborted()
    if (setup.signal.aborted) {
      const code = setup.stalled.aborted ? 'ssh_upload_stalled' : 'ssh_setup_timeout'
      console.warn('[ssh] Mio Server setup timed out', code)
      return { kind: 'relay', reason: 'failed', code }
    }
    if (error instanceof RemoteInstallLockBusyError) {
      return { kind: 'relay', reason: 'deferred', code: 'ssh_install_busy' }
    }
    if (
      error instanceof MiodHostUnsupportedError ||
      error instanceof MiodArtifactsUnavailableError
    ) {
      return {
        kind: 'relay',
        reason: 'miod_unavailable',
        detail:
          error instanceof MiodHostUnsupportedError ? 'unsupported_host' : 'artifacts_unavailable'
      }
    }
    console.warn('[ssh] Mio Server setup failed', error instanceof Error ? error.name : 'unknown')
    // A launch the host proved was refused by a live unmanaged owner names the fix; retrying cannot succeed.
    if (error instanceof MiodLaunchReadinessError && error.code) {
      return { kind: 'relay', reason: 'failed', detail: error.message, code: error.code }
    }
    return {
      kind: 'relay',
      reason: 'failed',
      detail: 'Mio Server setup failed. Connect again to retry.'
    }
  }
}

async function provisionServer(
  target: SshTarget,
  connection: SshConnection,
  transport: MiodHostTransport,
  signal: AbortSignal,
  report: ReportSetup,
  deployServer: boolean
): Promise<SshManagedServerStatus | null> {
  const userDataPath = getProfileUserDataPath()
  const { targetStore, claims } = requireManagedMiodInfrastructure()
  const environments = await listEnvironments(userDataPath, { recoverBlankStore: true })
  signal.throwIfAborted()
  const current = targetStore.getTarget(target.id)
  if (!current || current.generation !== target.generation) {
    throw new Error('SSH registration changed during connection')
  }
  const owner = getManagedMiodFenceEnvironmentId(current)
  const registered = environments.find((entry) => entry.id === owner)
  if (registered) {
    assertRuntimeEnvironmentNotReconciling(registered)
    const access = getRuntimeSshAccess(registered)
    if (access?.sshTargetId !== target.id || access.sshTargetGeneration !== current.generation) {
      throw new Error('The saved SSH registration no longer matches this server')
    }
    clearRuntimeEnvironmentManualDisconnect(registered.id)
    report({ kind: 'setting-up', phase: 'connecting' })
    await ensureMiodManagedTunnel(userDataPath, registered.id)
    return { kind: 'managed', environmentId: registered.id }
  }
  if (!deployServer) {
    // Only an interrupted empty-host install can be released without a migration journal.
    if (
      !owner ||
      current.miodProvisioning?.requestId !== owner ||
      !claims.release(target.id, owner)
    ) {
      throw new Error('SSH registration is reserved for another server')
    }
    await claims.flush()
    return null
  }
  const environmentId = owner ?? current.miodProvisioning?.requestId ?? randomUUID()
  const name = current.miodProvisioning?.name ?? current.label
  if (findCollidingEnvironmentName(environments, name)) {
    return {
      kind: 'relay',
      reason: 'refused',
      detail: 'A Mio server with this name already exists. Rename the SSH host and retry.'
    }
  }
  const ownerRecorded = current.miodProvisioning?.requestId === environmentId
  if (!claims.preflight(target.id, { environmentId, recorded: ownerRecorded }).claimable) {
    return {
      kind: 'relay',
      reason: 'refused',
      detail: 'This SSH host has existing projects, saved connections or other dependent state.'
    }
  }
  const claimed = claims.claim(target.id, environmentId, { deployName: name, ownerRecorded })
  let registeredSuccessfully = false
  try {
    await claims.flush(signal)
    if (claimed.generation === undefined) {
      throw new Error('Missing SSH registration generation')
    }
    const serving = await startServer(claimed, transport, signal, report)
    if ('kind' in serving) {
      return serving
    }
    signal.throwIfAborted()
    report({ kind: 'setting-up', phase: 'connecting' })
    const tunnel = deployedMiodTunnelChecks(serving.readiness, serving.reprobe)
    const localPort = await startMiodManagedTunnel(
      environmentId,
      claimed,
      connection,
      tunnel.remotePort,
      {
        ...tunnel,
        preferredPort: MIOD_MANAGED_REMOTE_PORT
      }
    )
    signal.throwIfAborted()
    await addManagedMiodEnvironment(userDataPath, {
      id: environmentId,
      name,
      pairingCode: tunneledMiodPairingCode(tunnel.verifiedReadiness(), localPort),
      miodDeployment: {
        sshTargetId: target.id,
        sshTargetGeneration: claimed.generation,
        localPort,
        remotePort: MIOD_MANAGED_REMOTE_PORT
      }
    })
    registeredSuccessfully = true
    return { kind: 'managed', environmentId }
  } finally {
    if (!registeredSuccessfully) {
      await closeMiodManagedTunnel(environmentId)
      // A failed reply may follow a committed catalog write. Keep that server's ownership.
      const saved = await listEnvironments(userDataPath)
      if (
        !saved.some((entry) => entry.id === environmentId) &&
        claims.release(target.id, environmentId)
      ) {
        await claims.flush()
      }
    }
  }
}

async function startServer(
  target: SshTarget,
  connection: MiodHostTransport,
  signal: AbortSignal,
  report: ReportSetup
): Promise<MiodRunningAdoption | SshManagedServerStatus> {
  const context = await resolveMiodRemoteContext(target, connection, signal)
  report({ kind: 'setting-up', phase: 'deploying' })
  const slot = managedMiodSlot(context, MIOD_MANAGED_REMOTE_PORT, signal)
  const recovery = await recoverInterruptedMiodActivation(slot)
  if (recovery.outcome === 'pending' || recovery.outcome === 'refused') {
    return {
      kind: 'relay',
      reason: 'deferred',
      detail: 'Mio Server activation is pending. Retry after the current operation finishes.'
    }
  }
  if (recovery.outcome === 'recovered') {
    context.activationRecord = await readMiodActivationRecord(slot)
  }
  const localMiodDir = await materializeMiodArtifact(context.serverTarget, { signal })
  const version = await readLocalFullVersion(localMiodDir)
  const adopted = await adoptRunningMiodVersion(slot, context.activationRecord, version)
  if (adopted) {
    return 'outcome' in adopted
      ? { kind: 'relay', reason: 'deferred', code: adopted.code }
      : adopted
  }
  if (context.activationRecord.active && context.activationRecord.active !== version) {
    context.activationRecord = await readMiodActivationRecord(slot)
  }
  const hold = await holdWslForSshUpgrade(context, signal)
  try {
    const appVersion = process.env.MIO_APP_VERSION ?? getAppEnvironment().getVersion()
    const result = await deployMiod({
      ...slot,
      localMiodDir,
      target: context.serverTarget,
      ...managedMiodDeployPolicy(context, appVersion, 'connect'),
      onInstalled: () => report({ kind: 'setting-up', phase: 'starting' }),
      appVersion
    })
    if (result.outcome === 'installed-not-activated') {
      return { kind: 'relay', reason: 'deferred', code: result.code }
    }
    if (result.outcome === 'already-active') {
      await wakeAlreadyActiveMiod(slot)
    }
    const reprobe = () =>
      probeManagedMiodReadiness(context, localMiodDir, result.fullVersion, signal)
    return { version: result.fullVersion, readiness: await reprobe(), reprobe }
  } finally {
    hold?.release()
  }
}
