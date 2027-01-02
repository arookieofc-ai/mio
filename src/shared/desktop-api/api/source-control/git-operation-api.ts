import type { BulkDiscardReply } from '../../../source-control/listing/source-control-discard-all-sequence'
import type {
  GitCommitAction,
  GitCommitActionResult
} from '../../../git/commands/git-commit-action'
import type {
  GitForkSyncExpectedUpstream,
  GitForkSyncResult
} from '../../../git/remotes/git-fork-sync'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import type {
  GitAbortOperationRequest,
  ContinueRebaseAction,
  ContinueRebaseRequest,
  ContinueRebaseResult,
  RebaseFromBaseResult
} from '../../../git/status/git-status-types'
import type {
  GitWorktreeArgs,
  GitRemoteArgs,
  GitCommitArgs,
  GitFileArgs
} from './git-worktree-args'
import type { GitStageWorktreeScope } from '../../../git/paths/git-stage-worktree-scope'
import type { ConflictResolution } from '../../../source-control/listing/source-control-entry-actions'
import type { HostedReviewProvider } from '../../../source-control/hosted-review/hosted-review-contracts'
import type { ResolvedSourceControlAiGenerationParams } from '../../../source-control/ai/source-control-ai-operation-resolution'
import type { SourceControlAiSettings } from '../../../source-control/ai/settings/source-control-ai-settings-types'
import type { TextGenerationFailureFields } from '../../../text-generation/text-generation-failure-copy'

type GitFileListArgs = GitWorktreeArgs & {
  filePaths: string[]
}

type GitSequencerArgs = GitWorktreeArgs & {
  operation: GitCommitAction
}

type GitGenerationArgs = GitWorktreeArgs & {
  /** Raw (unstripped) worktree meta key; validated against worktreePath in main. */
  worktreeId?: string
  repoId?: string
  sourceControlAiResolvedParams?: ResolvedSourceControlAiGenerationParams
  sourceControlAi?: SourceControlAiSettings
  agentCmdOverrides?: Partial<Record<TuiAgent, string>>
}

export type GitOperationApi = {
  appendGitignore: (args: { worktreePath: string; folderName: string }) => Promise<boolean>
  abortMerge: (args: GitWorktreeArgs & GitAbortOperationRequest) => Promise<void>
  abortRebase: (args: GitWorktreeArgs & GitAbortOperationRequest) => Promise<void>
  continueRebase: (
    args: GitWorktreeArgs & {
      action?: ContinueRebaseAction
    } & ContinueRebaseRequest
  ) => Promise<ContinueRebaseResult>
  rebaseAutoStash: (args: GitWorktreeArgs) => Promise<boolean>
  fetch: (args: GitRemoteArgs) => Promise<void>
  syncFork: (
    args: GitWorktreeArgs & {
      expectedUpstream: GitForkSyncExpectedUpstream
    }
  ) => Promise<GitForkSyncResult>
  push: (
    args: GitRemoteArgs & {
      publish?: boolean
      forceWithLease?: boolean
    }
  ) => Promise<void>
  pull: (args: GitRemoteArgs) => Promise<void>
  fastForward: (args: GitRemoteArgs) => Promise<void>
  rebaseFromBase: (
    args: GitWorktreeArgs & {
      baseRef: string
    }
  ) => Promise<RebaseFromBaseResult>
  commit: (
    args: GitWorktreeArgs & {
      message: string
    }
  ) => Promise<{ success: boolean; error?: string }>
  createBranch: (
    args: GitWorktreeArgs & {
      name: string
      startPoint: string
    }
  ) => Promise<GitCommitActionResult>
  cherryPick: (args: GitCommitArgs) => Promise<GitCommitActionResult>
  revert: (args: GitCommitArgs) => Promise<GitCommitActionResult>
  sequencerAbort: (args: GitSequencerArgs & GitAbortOperationRequest) => Promise<void>
  sequencerContinue: (args: GitSequencerArgs) => Promise<GitCommitActionResult | void>
  completeMerge: (args: GitWorktreeArgs) => Promise<{ success: boolean; error?: string }>
  generateCommitMessage: (
    args: GitGenerationArgs
  ) => Promise<
    | { success: true; message: string; agentLabel?: string }
    | ({ success: false; canceled?: boolean } & TextGenerationFailureFields)
  >
  cancelGenerateCommitMessage: (args: GitWorktreeArgs) => Promise<void>
  generatePullRequestFields: (
    args: GitGenerationArgs & {
      base: string
      title: string
      body: string
      draft: boolean
      provider?: HostedReviewProvider
      useTemplate?: boolean
    }
  ) => Promise<
    | {
        success: true
        fields: { base: string; title: string; body: string; draft: boolean }
        agentLabel?: string
        branchChangedByPreparation?: boolean
      }
    | ({
        success: false
        canceled?: boolean
        branchChangedByPreparation?: boolean
      } & TextGenerationFailureFields)
  >
  cancelGeneratePullRequestFields: (args: GitWorktreeArgs) => Promise<void>
  stage: (args: GitFileArgs) => Promise<void>
  resolveConflict: (
    args: GitFileArgs & {
      resolution: ConflictResolution
    }
  ) => Promise<void>
  bulkStage: (
    args: GitFileListArgs & {
      scope?: GitStageWorktreeScope
    }
  ) => Promise<void>
  unstage: (args: GitFileArgs) => Promise<void>
  bulkUnstage: (args: GitFileListArgs) => Promise<void>
  discard: (args: GitFileArgs) => Promise<void>
  bulkDiscard: (
    args: GitFileListArgs & {
      stagedPaths?: string[]
    }
  ) => Promise<void | BulkDiscardReply>
}
