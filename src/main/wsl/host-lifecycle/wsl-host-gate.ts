import {
  isWslHostsInternalGateOpen,
  publishWslHostsGateState,
  resolveWslHostsGateState,
  type WslHostsGateState
} from '../../../shared/remote-runtime/wsl-hosts/wsl-host-internal-gate'
import type { MiodDeploymentLink } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { wslHostRunRefusal, WSL_HOST_REMOVING_MESSAGE } from './wsl-host-add-admission'

import { resolveWslBridgeOfflineForRun, wslMoveAutoMoveBucket } from './wsl-bridge-offline-policy'
import { wslMoveAutoMovesBridgeProjects } from '../../../shared/wsl-move/wsl-move-rollout-stage'

type WslLaunchSettings = { experimentalWslHosts?: boolean; telemetry?: { installId?: string } }

export function wslMoveAutoStartsEnabled(settings: WslLaunchSettings): boolean {
  return process.env.MIO_WSL_MOVE_AUTO !== '0' && wslHostsOptedIn(settings)
}

export function wslMoveAutoMovesBridgeProjectsFor(settings: WslLaunchSettings): boolean {
  return (
    wslMoveAutoStartsEnabled(settings) &&
    wslMoveAutoMovesBridgeProjects(wslMoveAutoMoveBucket(settings.telemetry?.installId))
  )
}

export function configureWslBridgeOfflinePolicy(args: {
  store: {
    getSettings(): WslLaunchSettings
  }
  platform?: string
  desktopLauncher: boolean
  automaticMovesEnabled?: (() => boolean) | null
}): boolean {
  const settings = args.store.getSettings()
  return resolveWslBridgeOfflineForRun(settings.telemetry?.installId, {
    gateOpen:
      (args.platform ?? process.platform) === 'win32' && args.desktopLauncher && wslHostsGateOpen(),
    optedIn: wslHostsOptedIn(settings),
    automaticMovesEnabled: () =>
      wslMoveAutoMovesBridgeProjectsFor(args.store.getSettings()) &&
      args.automaticMovesEnabled?.() === true
  })
}

export const WSL_HOSTS_GATED_OFF_MESSAGE = 'WSL hosts are turned off for this launch of Mio.'

// Fixed for the run once main reads the disk; nothing can create a host or a move while not open.
let promoted: { hasSavedWslHost: boolean; hasWslMoveCutover: boolean } | null = null
// Also fixed for the run: a mid-run flip could pull a live host or an in-flight move from under the user.
let policyBlocked = false

export function resolveWslHostLaunchGate(facts: NonNullable<typeof promoted>): void {
  promoted = facts
  publishWslHostsGateState(wslHostsGateState())
}

export function wslHostsGateState(): WslHostsGateState {
  return resolveWslHostsGateState({
    gateOpen: wslHostsGateOpen(),
    hasSavedWslHost: promoted?.hasSavedWslHost ?? false,
    hasWslMoveCutover: promoted?.hasWslMoveCutover ?? false
  })
}

/**
 * Stage 1 is opt-in: work that changes behaviour for projects the user already has needs the
 * WSL hosts setting on as well as the gate, so turning the setting off (rollback layer 1) undoes it.
 * A block learned this run undoes it too, the moment it lands.
 */
export function wslHostsOptedIn(
  settings: { experimentalWslHosts?: boolean } | null | undefined
): boolean {
  return settings?.experimentalWslHosts === true && wslHostsAcceptNewWork()
}

/** The internal gate itself, less a remote policy block: adding hosts and starting moves need it. */
export function wslHostsGateOpen(): boolean {
  return isWslHostsInternalGateOpen(process.env) && !policyBlocked
}

// A block the live policy fetch cached during this run. It stops new work at once; the gate
// itself (and so what is served) changes only at the next launch, so nothing is stranded.
let liveBlockNoted = false

/** Adding hosts and starting moves: the gate open at launch, less a block learned since. */
export function wslHostsAcceptNewWork(): boolean {
  return wslHostsGateOpen() && !liveBlockNoted
}

/** Saved hosts and moved projects stay reachable: `open` or `serve-only`. */
export function wslHostsServing(): boolean {
  return wslHostsGateState() !== 'closed'
}

/** A persisted WSL host while the gate is closed: left on disk, but never listed or reached. */
export function isGatedOffWslHost(environment: {
  miodDeployment?: MiodDeploymentLink | null
}): boolean {
  return environment.miodDeployment?.kind === 'wsl' && !wslHostsServing()
}

export function assertWslHostReachable(environment: {
  miodDeployment?: MiodDeploymentLink | null
}): void {
  if (isGatedOffWslHost(environment)) {
    throw new Error(WSL_HOSTS_GATED_OFF_MESSAGE)
  }
}

export function assertWslHostRunAllowed(
  gate: Parameters<typeof wslHostRunRefusal>[0],
  removing: ReadonlySet<string>,
  environmentId: string
): void {
  const refusal = wslHostRunRefusal(gate)
  if (refusal || removing.has(environmentId)) {
    throw new Error(refusal?.message ?? WSL_HOST_REMOVING_MESSAGE)
  }
}

export function wslHostRuntimeCallGuard(
  message: string,
  _reason: 'parked' | 'unavailable' | 'idle'
): Error {
  return new Error(message)
}
