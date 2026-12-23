import { createHash } from 'node:crypto'
import {
  WSL_BRIDGE_OFFLINE_DEFAULT_ROLLOUT_PERCENT,
  wslMoveRolloutIncludesBucket,
  type WslMoveRollout
} from '../../../shared/wsl-move/wsl-move-rollout-stage'

/** Same install bucket as automatic moves, so widening either rollout only adds installs. */
export function wslMoveAutoMoveBucket(installId: string | undefined): number | null {
  if (!installId) {
    return null
  }
  return (
    createHash('sha256').update(`wsl-move-auto-move:${installId}`).digest().readUInt32BE(0) % 100
  )
}

function percentOf(rollout: WslMoveRollout): number {
  return typeof rollout === 'boolean' ? (rollout ? 100 : 0) : rollout
}

function automaticMovesAllowed(enabled: (() => boolean) | null | undefined): boolean {
  if (!enabled) {
    return false
  }
  try {
    return enabled()
  } catch {
    return false
  }
}

export type WslBridgeOfflineResolution = {
  gateOpen: boolean
  optedIn: boolean
  /** Present only in a process that can automatically migrate this install. */
  automaticMovesEnabled?: (() => boolean) | null
}

/**
 * Decides once, then only narrows. Automatic movement and live policy can turn the bridge back on
 * only by a later process resolving again, never mid-run.
 */
export class WslBridgeOfflinePolicy {
  readonly bucket: number | null
  private liveCapPercent: number | null = null
  private liveRejected = false
  private resolution: WslBridgeOfflineResolution | null = null
  private enabled = false

  constructor(
    installId: string | undefined,
    private readonly launchRollout: WslMoveRollout = WSL_BRIDGE_OFFLINE_DEFAULT_ROLLOUT_PERCENT
  ) {
    this.bucket = wslMoveAutoMoveBucket(installId)
  }

  /** A successful live read can only lower this run's cap, including before resolution. */
  noteLivePolicy(rollout: WslMoveRollout): void {
    this.liveCapPercent = Math.min(this.liveCapPercent ?? 100, percentOf(rollout))
    if (this.enabled && !this.matchesLiveCap()) {
      this.enabled = false
    }
  }

  noteLivePolicyRejected(): void {
    this.liveRejected = true
    this.enabled = false
  }

  resolve(input: WslBridgeOfflineResolution): boolean {
    if (this.resolution) {
      return this.isEnabled()
    }
    this.resolution = input
    this.enabled =
      input.gateOpen &&
      input.optedIn &&
      automaticMovesAllowed(input.automaticMovesEnabled) &&
      wslMoveRolloutIncludesBucket(this.launchRollout, this.bucket) &&
      !this.liveRejected &&
      this.matchesLiveCap()
    return this.enabled
  }

  /** Recheck live automatic-move eligibility; the first no stays off for the rest of the run. */
  isEnabled(): boolean {
    if (!this.enabled) {
      return false
    }
    if (this.liveRejected || !this.matchesLiveCap()) {
      this.enabled = false
      return false
    }
    if (!automaticMovesAllowed(this.resolution?.automaticMovesEnabled)) {
      this.enabled = false
      return false
    }
    return true
  }

  private matchesLiveCap(): boolean {
    return (
      this.liveCapPercent === null || wslMoveRolloutIncludesBucket(this.liveCapPercent, this.bucket)
    )
  }
}

let runPolicy: WslBridgeOfflinePolicy | null = null

export function resolveWslBridgeOfflineForRun(
  installId: string | undefined,
  input: WslBridgeOfflineResolution
): boolean {
  runPolicy ??= new WslBridgeOfflinePolicy(installId)
  return runPolicy.resolve(input)
}

export function wslBridgeOffline(): boolean {
  return runPolicy?.isEnabled() ?? false
}

export function resetWslBridgeOfflineForTests(): void {
  runPolicy = null
}
