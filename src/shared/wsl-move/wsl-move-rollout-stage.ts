/** Only a desktop that can complete a move may enter Stage 2. */
export const WSL_MOVE_STAGE2_DEFAULT_ROLLOUT_PERCENT = 100

/** The share of installs outside Stage 1 that may turn the bridge offline. */
export const WSL_BRIDGE_OFFLINE_DEFAULT_ROLLOUT_PERCENT = 25

export type WslMoveRollout = boolean | number

/** Buckets run 0-99; an install without one is only in a rollout that reaches everyone. */
export function wslMoveRolloutIncludesBucket(
  rollout: WslMoveRollout,
  bucket: number | null
): boolean {
  if (typeof rollout === 'boolean') {
    return rollout
  }
  return rollout >= 100 || (bucket !== null && bucket < rollout)
}

export function wslMoveAutoMovesBridgeProjects(bucket: number | null = null): boolean {
  return wslMoveRolloutIncludesBucket(WSL_MOVE_STAGE2_DEFAULT_ROLLOUT_PERCENT, bucket)
}
