import type {
  WorktreeAdminProbeResult,
  WorktreeCatalogObservation,
  WorktreeCatalogVerifier
} from './repo-worktree-catalog-observation'

type Verification =
  | { reuse: true; proof: boolean }
  | { reuse: false; probe: Promise<WorktreeAdminProbeResult> | null }

/** Reuse when a probe proves, or cannot yet disprove (#19312), that rows fingerprinted before their scan still hold. */
export async function verify(
  observation: WorktreeCatalogObservation,
  verifier: WorktreeCatalogVerifier,
  now: number
): Promise<Verification> {
  // Without a fingerprint from before its scan, no probe can certify these rows.
  if (
    observation.outcome.kind !== 'rows' ||
    !observation.adminFingerprint ||
    now - observation.startedAt >= observation.ceilingMs
  ) {
    return { reuse: false, probe: null }
  }
  const probe = verifier.probe()
  const current = await probe
  if (current === 'timeout') {
    // Unknown is not proof, but rescanning slow mounts on every read amplifies load (#19312).
    verifier.onUnknown?.('probe expired')
    return { reuse: true, proof: false }
  }
  // A mismatching probe settled before the rescan, so it becomes that scan's fingerprint.
  if (current.fingerprint !== null && observation.adminFingerprint === current.fingerprint) {
    extendReconcileCeiling(observation, verifier)
    return { reuse: true, proof: true }
  }
  return { reuse: false, probe }
}

/** Idle repos keep a proven fingerprint longer; real admin changes still mismatch and rescan at once. */
function extendReconcileCeiling(
  observation: WorktreeCatalogObservation,
  verifier: WorktreeCatalogVerifier
): void {
  const max = verifier.maxCeilingMs
  if (max === undefined || observation.ceilingMs >= max) {
    return
  }
  observation.ceilingMs = Math.min(observation.ceilingMs * 2, max)
}
