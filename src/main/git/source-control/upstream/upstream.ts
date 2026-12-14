import type { GitUpstreamStatus } from '../../../../shared/git/status/git-status-types'
import type { GitPushTarget } from '../../../../shared/worktree/types'
import { analyzeExactDiffTwins } from '../../../../shared/git/branches/git-branch-exact-commit-diffs'
import type { DivergedUpstreamProbe } from '../../../../shared/git/remotes/git-upstream-status'
import {
  isNoUpstreamError,
  normalizeGitErrorMessage
} from '../../../../shared/git/remotes/git-remote-error'
import { getEffectiveGitUpstreamStatus } from '../../../../shared/git/remotes/git-effective-upstream'
import { getPublishTargetStatus } from '../../../../shared/git/remotes/git-publish-target-status'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { isMaxBufferOverflowError } from '../../command-runner/process-capture/max-buffer-overflow'
import { validateGitPushTarget } from '../../remotes/push-target-validation'
import { nativeAndWslGitUpstreamStatusReadOwner } from './git-upstream-status-read-owner'
import type { GitAdmissionTier } from '../../../../shared/rpc-contract/source-control/git-admission-tier-params'

type GitExecOptions = {
  wslDistro?: string
  admissionTier?: GitAdmissionTier
}

export function invalidateGitUpstreamStatusReads(): void {
  nativeAndWslGitUpstreamStatusReadOwner.invalidate()
}

function gitExecOptions(
  cwd: string,
  options: GitExecOptions = {}
): { cwd: string; wslDistro?: string; admissionTier?: GitAdmissionTier } {
  return {
    cwd,
    ...(options.wslDistro ? { wslDistro: options.wslDistro } : {}),
    ...(options.admissionTier ? { admissionTier: options.admissionTier } : {})
  }
}

const COMMIT_OID_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

async function readDivergedTipOids(
  worktreePath: string,
  upstreamName: string,
  options: GitExecOptions
): Promise<{ headOid: string; upstreamOid: string } | null> {
  try {
    const { stdout } = await gitExecFileAsync(
      ['rev-parse', 'HEAD^{commit}', `${upstreamName}^{commit}`],
      gitExecOptions(worktreePath, options)
    )
    const [headOid = '', upstreamOid = '', ...rest] = stdout.trim().split(/\s+/)
    return rest.length === 0 &&
      COMMIT_OID_PATTERN.test(headOid) &&
      COMMIT_OID_PATTERN.test(upstreamOid)
      ? { headOid, upstreamOid }
      : null
  } catch {
    return null
  }
}

async function walkDivergedUpstream(
  worktreePath: string,
  headOid: string,
  upstreamOid: string,
  options: GitExecOptions,
  onExactDiffRead?: () => void
): Promise<DivergedUpstreamProbe> {
  const baseExecOptions = gitExecOptions(worktreePath, options)
  let ranExactDiffRead = false
  try {
    const { rightCommitsHaveExactLeftTwins, leftHasPatchIdCollision } = await analyzeExactDiffTwins(
      (argv, execOptions) => {
        if (argv[0] === 'log') {
          ranExactDiffRead = true
          onExactDiffRead?.()
        }
        return gitExecFileAsync(argv, {
          ...baseExecOptions,
          ...(execOptions?.stdin !== undefined ? { stdin: execOptions.stdin } : {}),
          ...(execOptions?.encoding ? { encoding: execOptions.encoding } : {})
        })
      },
      headOid,
      upstreamOid
    )
    return {
      behindCommitsArePatchEquivalent: rightCommitsHaveExactLeftTwins,
      ...(leftHasPatchIdCollision ? { hasPatchIdCollision: true } : {}),
      upstreamOid
    }
  } catch (error) {
    // Overflow is deterministic for this commit pair; the next poll must not trust the skipped rebase.
    if (isMaxBufferOverflowError(error)) {
      return {
        behindCommitsArePatchEquivalent: false,
        ...(ranExactDiffRead ? { hasPatchIdCollision: true } : {}),
        upstreamOid
      }
    }
    throw error
  }
}

async function probeDivergedUpstream(
  worktreePath: string,
  upstreamName: string,
  options: GitExecOptions = {}
): Promise<DivergedUpstreamProbe> {
  let sawPatchIdMatch = false
  try {
    const tips = await readDivergedTipOids(worktreePath, upstreamName, options)
    if (!tips) {
      return { behindCommitsArePatchEquivalent: false }
    }
    return await walkDivergedUpstream(worktreePath, tips.headOid, tips.upstreamOid, options, () => {
      sawPatchIdMatch = true
    })
  } catch {
    // Transient errors stay uncached; if a patch-id match was already seen, keep Sync from running pull --rebase.
    return {
      behindCommitsArePatchEquivalent: false,
      ...(sawPatchIdMatch ? { hasPatchIdCollision: true } : {})
    }
  }
}

async function readUpstreamStatus(
  worktreePath: string,
  pushTarget?: GitPushTarget,
  options: GitExecOptions = {}
): Promise<GitUpstreamStatus> {
  try {
    if (pushTarget) {
      const target = await validateGitPushTarget(worktreePath, pushTarget, options)
      return await getPublishTargetStatus(
        (args) => gitExecFileAsync(args, gitExecOptions(worktreePath, options)),
        target,
        (upstreamName) => probeDivergedUpstream(worktreePath, upstreamName, options)
      )
    }
    return await getEffectiveGitUpstreamStatus(
      (args) => gitExecFileAsync(args, gitExecOptions(worktreePath, options)),
      (upstreamName) => probeDivergedUpstream(worktreePath, upstreamName, options)
    )
  } catch (error) {
    // Suppress only proven no-upstream errors; auth, corruption and unavailable repos must surface.
    if (isNoUpstreamError(error)) {
      return {
        hasUpstream: false,
        ahead: 0,
        behind: 0
      }
    }
    // Normalize before IPC so renderer errors omit subprocess preambles and local paths.
    throw new Error(normalizeGitErrorMessage(error, 'upstream'))
  }
}

export function getUpstreamStatus(
  worktreePath: string,
  pushTarget?: GitPushTarget,
  options: GitExecOptions = {}
): Promise<GitUpstreamStatus> {
  const executionIdentity = options.wslDistro
    ? ({ kind: 'wsl', distro: options.wslDistro } as const)
    : ({ kind: 'native' } as const)
  return nativeAndWslGitUpstreamStatusReadOwner.read(
    executionIdentity,
    worktreePath,
    pushTarget,
    () => readUpstreamStatus(worktreePath, pushTarget, options)
  )
}
