import type { GitUpstreamStatus } from '../status/git-status-types'
import { parseGitRevListAheadBehindCounts } from '../refs/git-rev-list-output'

export type GitUpstreamDivergedProbeMode = 'exact' | 'fast'

export type GitCommandRunner = (args: string[]) => Promise<{ stdout: string }>

export type DivergedUpstreamProbe = {
  behindCommitsArePatchEquivalent?: boolean
  hasPatchIdCollision?: boolean
  // Tip OIDs so rebase markers and fast polls notice any ref movement on either side.
  headOid?: string
  upstreamOid?: string
}

/** Keep an earlier exact-diff verdict across fast polls while both tips and counts still match. */
export function preserveVerifiedDivergenceFields(
  prev: GitUpstreamStatus | undefined,
  next: GitUpstreamStatus
): GitUpstreamStatus {
  if (
    next.behindCommitsArePatchEquivalent !== undefined ||
    !prev ||
    prev.behindCommitsArePatchEquivalent === undefined ||
    !next.hasUpstream ||
    !prev.hasUpstream ||
    next.ahead <= 0 ||
    next.behind <= 0 ||
    prev.upstreamName !== next.upstreamName ||
    prev.ahead !== next.ahead ||
    prev.behind !== next.behind ||
    !next.headOid ||
    !next.upstreamOid ||
    prev.headOid !== next.headOid ||
    prev.upstreamOid !== next.upstreamOid
  ) {
    return next
  }
  return {
    ...next,
    behindCommitsArePatchEquivalent: prev.behindCommitsArePatchEquivalent,
    ...(prev.hasPatchIdCollision ? { hasPatchIdCollision: true } : {}),
    ...(prev.pushesToUpstream ? { pushesToUpstream: true } : {})
  }
}

export async function getGitUpstreamStatusForRef(
  runGit: GitCommandRunner,
  upstreamRef: string,
  upstreamName: string,
  probeDivergedUpstream?: (upstreamRef: string) => Promise<DivergedUpstreamProbe>
): Promise<GitUpstreamStatus> {
  const { stdout } = await runGit(['rev-list', '--left-right', '--count', `HEAD...${upstreamRef}`])
  const counts = parseGitRevListAheadBehindCounts(stdout)
  if (counts.status === 'unexpected-field-count') {
    throw new Error(`Unexpected git rev-list output: ${JSON.stringify(stdout)}`)
  }
  if (counts.status === 'unparseable-counts') {
    throw new Error(`Unparseable git rev-list counts: ${JSON.stringify(stdout)}`)
  }

  const diverged =
    counts.ahead > 0 && counts.behind > 0 && probeDivergedUpstream
      ? await probeDivergedUpstream(upstreamRef)
      : undefined

  return {
    hasUpstream: true,
    upstreamName,
    ahead: counts.ahead,
    behind: counts.behind,
    ...(diverged
      ? {
          ...(diverged.behindCommitsArePatchEquivalent !== undefined
            ? { behindCommitsArePatchEquivalent: diverged.behindCommitsArePatchEquivalent }
            : {}),
          ...(diverged.hasPatchIdCollision ? { hasPatchIdCollision: true } : {}),
          ...(diverged.headOid ? { headOid: diverged.headOid } : {}),
          ...(diverged.upstreamOid ? { upstreamOid: diverged.upstreamOid } : {})
        }
      : {})
  }
}

export function shouldForcePushWithLeaseForUpstream(
  status: GitUpstreamStatus | undefined
): boolean {
  return (
    status?.hasUpstream === true &&
    status.ahead > 0 &&
    status.behind > 0 &&
    status.behindCommitsArePatchEquivalent === true
  )
}

export function hasUpstreamPatchIdCollision(status: GitUpstreamStatus | undefined): boolean {
  return (
    status?.hasUpstream === true &&
    status.ahead > 0 &&
    status.behind > 0 &&
    status.hasPatchIdCollision === true &&
    status.behindCommitsArePatchEquivalent !== true
  )
}

// Create PR auto-prepare can fast-forward only behind-only branches with no local unique commits; share eligibility with intent resolution.
export function isBehindOnlyUpstream(status: GitUpstreamStatus | undefined): boolean {
  return status?.hasUpstream === true && status.ahead === 0 && status.behind > 0
}
