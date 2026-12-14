import type { GitCapabilityCache } from '../commands/git-capability-cache'
import { worktreeBaseRefFamily } from '../../worktree/base-refs/base-ref'
import { refreshBranchCleanupTargetRefs } from './git-branch-cleanup-fetch'
import {
  branchMergesWithoutTreeChanges,
  branchNetPatchMatchesTargetSquashCommit
} from './git-squash-patch-proof'
import { branchOnlyCommitsLandExactly } from './git-branch-exact-commit-diffs'
import { readOptionalGitRawStdout, readOptionalGitStdout } from './git-optional-stdout'

export type GitBranchCleanupExecOptions = {
  stdin?: string
  /** The command's object writes are throwaway; run it against a scratch object store. */
  discardWrittenObjects?: boolean
  /** Decode stdout one char per byte instead of as UTF-8. */
  encoding?: 'latin1'
}

export type GitBranchCleanupExec = (
  argv: string[],
  options?: GitBranchCleanupExecOptions
) => Promise<{ stdout: string }>

function isLocalTargetRef(ref: string): boolean {
  return ref === 'HEAD' || ref.startsWith('refs/heads/') || ref.startsWith('refs/tags/')
}

function addCandidateRef(candidates: string[], ref: string | null): void {
  const trimmed = ref?.trim()
  if (!trimmed || trimmed.startsWith('-') || candidates.includes(trimmed)) {
    return
  }
  candidates.push(trimmed)
}

async function qualifyCleanupTargetRef(
  runGit: GitBranchCleanupExec,
  ref: string | null
): Promise<string | null> {
  const trimmed = ref?.trim()
  if (!trimmed || trimmed.startsWith('-')) {
    return null
  }
  if (trimmed === 'HEAD' || trimmed.startsWith('refs/')) {
    return trimmed
  }
  return (
    (await readOptionalGitStdout(runGit, [
      'rev-parse',
      '--symbolic-full-name',
      '--verify',
      '--quiet',
      trimmed
    ])) ?? trimmed
  )
}

export async function getBranchCleanupTargetRefs(
  runGit: GitBranchCleanupExec,
  branchName: string
): Promise<string[]> {
  const [rawBranchBase, originHead, headSymbolicRef] = await Promise.all([
    readOptionalGitStdout(runGit, ['config', '--get', `branch.${branchName}.base`]),
    readOptionalGitStdout(runGit, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']),
    readOptionalGitStdout(runGit, ['symbolic-ref', '--quiet', 'HEAD'])
  ])
  const selfRef = `refs/heads/${branchName}`
  const candidates: string[] = []
  if (rawBranchBase) {
    // Git rejects `refs/heads/<name>@{upstream}`; pass the short branch name after `--end-of-options`.
    const [branchBase, upstreamRef, pushRef] = await Promise.all([
      qualifyCleanupTargetRef(runGit, rawBranchBase),
      readOptionalGitStdout(runGit, [
        'rev-parse',
        '--symbolic-full-name',
        '--verify',
        '--quiet',
        '--end-of-options',
        `${branchName}@{upstream}`
      ]),
      readOptionalGitStdout(runGit, [
        'rev-parse',
        '--symbolic-full-name',
        '--verify',
        '--quiet',
        '--end-of-options',
        `${branchName}@{push}`
      ])
    ])
    // A reused or renamed branch can record itself (or its own upstream/push ref) as base; never treat it as its own merge target.
    const isSelfTarget =
      !branchBase ||
      branchBase === selfRef ||
      (branchBase === 'HEAD' && headSymbolicRef === selfRef) ||
      worktreeBaseRefFamily(branchBase) === branchName ||
      branchBase === upstreamRef ||
      branchBase === pushRef
    if (!isSelfTarget) {
      addCandidateRef(candidates, branchBase)
    }
  }
  addCandidateRef(candidates, originHead)
  if (headSymbolicRef !== selfRef) {
    addCandidateRef(candidates, 'HEAD')
  }
  return candidates
}

async function resolveCommitOid(runGit: GitBranchCleanupExec, ref: string): Promise<string | null> {
  return readOptionalGitStdout(runGit, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
}

/** Null when Git could not count them. */
async function countBranchOnlyMergeCommits(
  runGit: GitBranchCleanupExec,
  targetOid: string,
  branchRef: string
): Promise<number | null> {
  const stdout = await readOptionalGitStdout(runGit, [
    'rev-list',
    '--right-only',
    '--merges',
    '--count',
    `${targetOid}...${branchRef}`
  ])
  return stdout !== null && /^\d+$/.test(stdout) ? Number(stdout) : null
}

export async function branchHasNoUnmergedChangesOnAnyTarget(
  runGit: GitBranchCleanupExec,
  branchName: string,
  targetRefs: string[],
  capabilities: GitCapabilityCache,
  knownBranchOid?: string
): Promise<boolean> {
  const branchRef = `refs/heads/${branchName}`
  const branchOid = knownBranchOid ?? (await resolveCommitOid(runGit, branchRef))
  if (!branchOid) {
    return false
  }

  for (const targetRef of targetRefs) {
    const targetOid = await resolveCommitOid(runGit, targetRef)
    if (!targetOid) {
      continue
    }
    if (targetOid === branchOid) {
      return true
    }
    // Shallow/unrelated histories cannot support a merge proof; avoid the expensive tree walk.
    const mergeBase = await readOptionalGitStdout(runGit, ['merge-base', targetOid, branchOid])
    if (!mergeBase) {
      continue
    }
    const branchChanges = await readOptionalGitRawStdout(runGit, [
      'diff',
      '--name-only',
      '--no-renames',
      mergeBase,
      branchOid
    ])
    if (!branchChanges) {
      // An unchanged tree does not prove empty or reverted commits were merged.
      try {
        await runGit(['merge-base', '--is-ancestor', branchOid, targetOid])
        return true
      } catch {
        continue
      }
    }
    if (await branchMergesWithoutTreeChanges(runGit, targetOid, branchOid, capabilities)) {
      return true
    }
    const branchOnlyMerges = await countBranchOnlyMergeCommits(runGit, targetOid, branchOid)
    // Why: the exact-diff proof below skips merges, so it may run only when Git says there are none.
    if (branchOnlyMerges === null) {
      continue
    }
    if (branchOnlyMerges > 0) {
      if (
        await branchNetPatchMatchesTargetSquashCommit(
          runGit,
          targetOid,
          branchOid,
          mergeBase,
          branchChanges ?? '',
          capabilities
        )
      ) {
        return true
      }
      continue
    }
    if (await branchOnlyCommitsLandExactly(runGit, targetOid, branchOid)) {
      return true
    }
  }

  return false
}

export async function branchHasNoUnmergedChangesWithLazyTargetRefresh(
  runGit: GitBranchCleanupExec,
  branchName: string,
  targetRefs: string[],
  capabilities: GitCapabilityCache,
  knownBranchOid?: string
): Promise<boolean> {
  // Why: an unrefreshed remote-tracking ref may no longer represent the remote's branch contents.
  const localTargetRefs = targetRefs.filter(isLocalTargetRef)
  const refreshDependentTargetRefs = targetRefs.filter((targetRef) => !isLocalTargetRef(targetRef))
  if (
    await branchHasNoUnmergedChangesOnAnyTarget(
      runGit,
      branchName,
      localTargetRefs,
      capabilities,
      knownBranchOid
    )
  ) {
    return true
  }
  const refreshed = await refreshBranchCleanupTargetRefs(runGit, refreshDependentTargetRefs)
  return branchHasNoUnmergedChangesOnAnyTarget(
    runGit,
    branchName,
    refreshed,
    capabilities,
    knownBranchOid
  )
}
