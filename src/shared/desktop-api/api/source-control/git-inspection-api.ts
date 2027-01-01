import type { GitBlameResult } from '../../../git/blame/git-blame-types'
import type {
  GitBranchCompareResult,
  GitCommitCompareResult,
  GitDiffResult
} from '../../../git/diff/git-diff-compare-types'
import type { GitMutationInFlight } from '../../../git/commands/git-mutation-in-flight'
import type {
  GitConflictOperation,
  GitStagingArea,
  GitStatusResult,
  GitUpstreamStatus
} from '../../../git/status/git-status-types'
import type { GitUpstreamDivergedProbeMode } from '../../../git/remotes/git-upstream-status'
import type {
  GitWorktreeArgs,
  GitRemoteArgs,
  GitCommitArgs,
  GitFileArgs
} from './git-worktree-args'
import type { WorktreeAtRiskLocalFiles } from '../../../worktree/removal/at-risk-local-files'
import type {
  GitHistoryItemRef,
  GitHistoryOptions,
  GitHistoryResult
} from '../../../git/history/git-history-types'
import type {
  CommitMessageAgentCapability,
  CommitMessageModelCapability
} from '../../../source-control/ai/generation/commit-message-agent-spec'

type GitDiffArgs = GitFileArgs & {
  oldPath?: string
  wakeWslDistro?: boolean
}

export type GitInspectionApi = {
  status: (
    args: GitWorktreeArgs & {
      admissionTier?: 'interactive' | 'status' | 'background'
      includeIgnored?: boolean
      includeLineStats?: boolean
      bypassEffectiveUpstreamNegativeCache?: boolean
      reuseLineStats?: boolean
      /** Merge-base OID to measure the branch line total against; omit to skip the work. */
      branchLineTotalMergeBase?: string
      requestToken?: string
      /** The active workspace's first status: a user act that may start its WSL distro. */
      wakeWslDistro?: boolean
    }
  ) => Promise<GitStatusResult>
  cancelStatus: (args: { requestToken: string }) => Promise<void>
  setStatusUpstreamRefWatch: (
    args: GitWorktreeArgs & {
      worktreeId: string
      executionHostId: string
      branch?: string
      upstreamName?: string
    }
  ) => Promise<void>
  submoduleStatus: (
    args: GitWorktreeArgs & {
      submodulePath: string
      area?: GitStagingArea
    }
  ) => Promise<GitStatusResult>
  checkIgnored: (
    args: GitWorktreeArgs & {
      paths: string[]
    }
  ) => Promise<string[]>
  atRiskLocalFiles: (
    args: GitWorktreeArgs & {
      /** Lets cancelAtRiskLocalFiles stop the scan once its preview closes. */
      requestToken?: string
    }
  ) => Promise<WorktreeAtRiskLocalFiles>
  cancelAtRiskLocalFiles: (args: { requestToken: string }) => Promise<void>
  findHugeFoldersToIgnore: (args: { worktreePath: string }) => Promise<string[]>
  refs: (
    args: GitWorktreeArgs & {
      query?: string
    }
  ) => Promise<GitHistoryItemRef[]>
  history: (
    args: GitWorktreeArgs & {
      wakeWslDistro?: boolean
    } & GitHistoryOptions
  ) => Promise<GitHistoryResult>
  conflictOperation: (args: GitWorktreeArgs) => Promise<GitConflictOperation>
  mutationInFlight: (args: GitWorktreeArgs) => Promise<GitMutationInFlight>
  diff: (
    args: GitDiffArgs & {
      staged: boolean
      compareAgainstHead?: boolean
    }
  ) => Promise<GitDiffResult>
  branchCompare: (
    args: GitWorktreeArgs & {
      baseRef: string
      admissionTier?: 'interactive' | 'status' | 'background'
    }
  ) => Promise<GitBranchCompareResult>
  commitCompare: (args: GitCommitArgs) => Promise<GitCommitCompareResult>
  upstreamStatus: (
    args: GitRemoteArgs & {
      divergedProbeMode?: GitUpstreamDivergedProbeMode
    }
  ) => Promise<GitUpstreamStatus>
  branchDiff: (
    args: GitDiffArgs & {
      compare: {
        baseRef: string
        baseOid: string
        headOid: string
        mergeBase: string
      }
    }
  ) => Promise<GitDiffResult>
  commitDiff: (
    args: GitDiffArgs & {
      commitOid: string
      parentOid?: string | null
    }
  ) => Promise<GitDiffResult>
  discoverCommitMessageModels: (args: {
    agentId: string
    worktreePath?: string
    connectionId?: string
  }) => Promise<
    | {
        success: true
        capability: CommitMessageAgentCapability
        models: CommitMessageModelCapability[]
        defaultModelId: string
        catalogOrigin: 'probe' | 'spec'
      }
    | { success: false; error: string }
  >
  remoteFileUrl: (
    args: GitWorktreeArgs & {
      relativePath: string
      line: number
      endLine?: number
    }
  ) => Promise<string | null>
  remoteCommitUrl: (
    args: GitWorktreeArgs & {
      sha: string
    }
  ) => Promise<string | null>
  blame: (
    args: GitFileArgs & {
      knownHeadOid?: string
    }
  ) => Promise<GitBlameResult>
}
