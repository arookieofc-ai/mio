/**
 * WSL hosts Stage 1: the setting governs new projects only. A project the user already has in a
 * distro moves only by their own act (accepting the offer for it, or a move they start); nothing
 * moves it automatically. Stage 2 flips this to let the orchestrator move bridge projects itself.
 */
export const WSL_MOVE_AUTO_MOVES_BRIDGE_PROJECTS = false

/** The share of installs outside Stage 1 that may turn the bridge offline. */
export const WSL_BRIDGE_OFFLINE_DEFAULT_ROLLOUT_PERCENT = 10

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

export function wslMoveAutoMovesBridgeProjects(): boolean {
  return WSL_MOVE_AUTO_MOVES_BRIDGE_PROJECTS
}
