import type { WslHostDeploymentRecord } from '../../../shared/remote-runtime/host-store/wsl-host-deployment-store'
import { resolveEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { isWslHostRuntimeEnvironment } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { WslHostStatus } from '../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import type { WslMiodConnectionStatus } from '../miod/wsl-miod-connection-status'
import { readConfirmedRunningWslDistros } from '../discovery/wsl-background-distro-gate'
import { readWslDistroRegistryIdShared } from '../discovery/wsl-distro-registry-id'
import type { WslHostConnector, WslHostServiceDependencies } from './wsl-host-connector-contract'
import { launchDeferrals, type LaunchDeferral } from './wsl-host-launch-retry'
import { sameWslDistro } from './wsl-host-add-admission'
import { isWslHostIdleStopped } from './wsl-host-idle-stop'
import type { WslMiodConnection } from '../miod/wsl-miod-connection-types'
import { isRuntimeEnvironmentManuallyDisconnected } from '../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { isNoBootRefusal, WslMiodNotInstalledError } from '../miod/wsl-miod-connection-errors'
import { isFinalWslMiodFailure } from '../miod/wsl-miod-liveness-recovery'

export type WslHostLaunchPort = {
  signal: AbortSignal
  deps: WslHostServiceDependencies
  connector: WslHostConnector
  records: () => Promise<WslHostDeploymentRecord[]>
  mayWake: (record: WslHostDeploymentRecord) => boolean
  status: (environmentId: string) => WslHostStatus | undefined
  publish: (
    record: WslHostDeploymentRecord,
    status: WslMiodConnectionStatus,
    connection?: WslMiodConnection | null
  ) => void
  onStatusesChanged: (listener: () => void) => () => void
}

export type WslHostLaunchSkip =
  | 'opted-out'
  | 'gated'
  | 'idle-stopped'
  | 'update-pending'
  | 'already-handled'

const CONNECTING: WslMiodConnectionStatus = { state: 'connecting' }
const READY: WslMiodConnectionStatus = { state: 'ready', census: null }
const CLOSED: WslMiodConnectionStatus = { state: 'closed' }
const STOPPED: WslMiodConnectionStatus = {
  state: 'distro-stopped',
  terminals: 'exited',
  recovering: false
}
const RESTING_STATES = new Set<WslHostStatus['state']>(['distro-stopped', 'idle', 'closed'])
const launched = new WeakSet<WslHostConnector>()

export function wslHostLaunchSkip(
  port: Pick<WslHostLaunchPort, 'deps' | 'connector' | 'mayWake' | 'status'>,
  record: WslHostDeploymentRecord,
  retry = false
): WslHostLaunchSkip | null {
  if (
    record.connectOnLaunch === false ||
    isRuntimeEnvironmentManuallyDisconnected(record.environmentId)
  ) {
    return 'opted-out'
  }
  if (!port.deps.isEnabled() || !port.mayWake(record)) {
    return 'gated'
  }
  if (isWslHostIdleStopped(record.environmentId)) {
    return 'idle-stopped'
  }
  const status = port.status(record.environmentId)
  if (status?.deferredUpdate) {
    return 'update-pending'
  }
  const resting =
    !status || RESTING_STATES.has(status.state) || (retry && status.state === 'failed')
  if (!resting || port.connector.get(record.distro)) {
    return 'already-handled'
  }
  return null
}

export async function connectWslHostsAtLaunch(port: WslHostLaunchPort): Promise<void> {
  if (launched.has(port.connector)) {
    return
  }
  launched.add(port.connector)
  const candidates = (await port.records()).filter((record) => !wslHostLaunchSkip(port, record))
  if (candidates.length === 0) {
    return
  }
  const read = await (port.deps.readRunningDistros ?? readConfirmedRunningWslDistros)()
  const deferral = launchDeferrals(port, (environmentId, held, retry) =>
    attemptWslHostLaunchConnect(port, environmentId, held, retry)
  )
  for (const record of candidates) {
    const running =
      read.status === 'confirmed' &&
      read.distros.some((distro) => sameWslDistro(distro, record.distro))
    if (running) {
      await attemptWslHostLaunchConnect(port, record.environmentId, deferral)
      continue
    }
    if (wslHostLaunchSkip(port, record)) {
      continue
    }
    if (read.status === 'confirmed') {
      port.publish(record, STOPPED)
    }
    deferral.untilRunning(record)
  }
}

async function attemptWslHostLaunchConnect(
  port: WslHostLaunchPort,
  environmentId: string,
  deferral: LaunchDeferral,
  retry = false
): Promise<void> {
  const record = (await port.records()).find((entry) => entry.environmentId === environmentId)
  if (!record) {
    return
  }
  const blocked =
    launchAttemptBlock(port, record, retry) ??
    (await pairingBlock(port, record)) ??
    (await distroIdentityBlock(port, record)) ??
    launchAttemptBlock(port, record, retry)
  if (blocked) {
    if (blocked === 'later') {
      deferral.retryLater(record)
    }
    return
  }
  if (!retry) {
    port.publish(record, CONNECTING)
  }
  const shown = port.status(environmentId)
  try {
    await port.connector.connect(record.distro, {
      noBoot: true,
      requireInstalled: true,
      signal: port.signal
    })
    if (!port.signal.aborted && port.status(environmentId) === shown) {
      const connection = port.connector.get(record.distro)
      port.publish(record, connection ? READY : CLOSED, connection)
    }
  } catch (error) {
    if (port.signal.aborted) {
      return
    }
    if (!retry && port.status(environmentId) === shown) {
      port.publish(record, CLOSED)
    }
    const state = port.status(environmentId)?.state
    if (state === 'ready' || state === 'connecting') {
      return
    }
    if (isNoBootRefusal(error)) {
      deferral.untilRunning(record)
    } else if (!isFinalLaunchFailure(error)) {
      deferral.retryLater(record)
    }
  }
}

function isFinalLaunchFailure(error: unknown): boolean {
  return error instanceof WslMiodNotInstalledError || isFinalWslMiodFailure(error)
}

type LaunchAttemptBlock = 'later' | 'final'

function launchAttemptBlock(
  port: WslHostLaunchPort,
  record: WslHostDeploymentRecord,
  retry: boolean
): LaunchAttemptBlock | null {
  const skip = wslHostLaunchSkip(port, record, retry)
  if (skip) {
    const unanswered = port.status(record.environmentId)?.state === 'unverifiable'
    return skip === 'already-handled' && unanswered ? 'later' : 'final'
  }
  return port.connector.isSettling(record.distro) ? 'later' : null
}

async function pairingBlock(
  port: WslHostLaunchPort,
  record: WslHostDeploymentRecord
): Promise<LaunchAttemptBlock | null> {
  try {
    const environment = await resolveEnvironment(port.deps.userDataPath(), record.environmentId)
    return isWslHostRuntimeEnvironment(environment) &&
      sameWslDistro(environment.miodDeployment.distro, record.distro)
      ? null
      : 'final'
  } catch {
    return 'later'
  }
}

async function distroIdentityBlock(
  port: WslHostLaunchPort,
  record: WslHostDeploymentRecord
): Promise<LaunchAttemptBlock | null> {
  if (!record.distroId) {
    return null
  }
  const read = port.deps.readDistroId ?? ((distro) => readWslDistroRegistryIdShared(distro))
  const distroId = await read(record.distro).catch(() => null)
  return distroId === record.distroId ? null : distroId === null ? 'later' : 'final'
}
