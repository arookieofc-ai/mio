import type { GhAccountBinding } from '../../../github/accounts/account-binding'
import type { AppStarSource } from '../../../github/repositories/gh-star-source'
import type { GhAuthDiagnostic } from '../../../github/accounts/auth-types'
import type { TaskSourceContext } from '../../../work-items/task-source-context'
import type {
  PRCheckDetail,
  PRCheckRunDetails,
  GitHubRerunPRChecksResult
} from '../../../github/checks/check-types'
import type {
  GitHubCommentResult,
  GitHubPRReviewCommentInput,
  GitHubReactionContent,
  PRComment
} from '../../../github/comments/comment-types'
import type {
  GitHubPRRefreshCandidate,
  GitHubPRRefreshEnqueueResult,
  GitHubPRRefreshEvent,
  GitHubPRRefreshReason,
  PRSnapshotReply
} from '../../../github/pull-requests/refresh/pull-request-refresh-types'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../github/repositories/repository-identity'
import type {
  GitHubPRCommitFiles,
  GitHubPRFile,
  GitHubPRFileContents,
  GitHubPRReviewDraftComment,
  GitHubPRReviewEvent,
  GitHubViewer,
  PRInfo
} from '../../../github/pull-requests/pull-request-types'
import type { GetRateLimitResult } from '../../../github/api/rate-limit-types'
import type { GitHubRepoSelectorArgs } from './github-work-item-api'

type RepoPathArgs = {
  repoPath: string
  repoId?: string
}

type PullRequestRepoArgs = RepoPathArgs & {
  repoOwnerExecutionHostId?: string
  sourceContext?: TaskSourceContext | null
  prRepo?: GitHubOwnerRepo | null
}

type PullRequestArgs = GitHubRepoSelectorArgs & {
  prNumber: number
  prRepo?: GitHubOwnerRepo | null
}

type PullRequestReviewersArgs = PullRequestArgs & {
  reviewers: string[]
}

type PullRequestMutationResult = { ok: true } | { ok: false; error: string }

export type GithubPullRequestApi = {
  viewer: () => Promise<GitHubViewer | null>
  repoSlug: (args: RepoPathArgs) => Promise<GitHubOwnerRepo | null>
  repoUpstream: (args: RepoPathArgs) => Promise<GitHubOwnerRepo | null>
  prForBranch: (
    args: RepoPathArgs & {
      repoOwnerExecutionHostId?: string
      branch: string
      linkedPRNumber?: number | null
      linkedPRUrl?: string
      fallbackPRNumber?: number | null
      acceptMergedFallbackPR?: boolean
      currentHeadOid?: string | null
      wakeWslDistro?: boolean
      userRefresh?: boolean
    }
  ) => Promise<PRInfo | null>
  refreshPRNow: (args: {
    candidate: GitHubPRRefreshCandidate
    reason?: GitHubPRRefreshReason
    userRefresh?: boolean
  }) => Promise<PRSnapshotReply>
  enqueuePRRefresh: (args: {
    candidate: GitHubPRRefreshCandidate
    reason: GitHubPRRefreshReason
    priority?: number
  }) => Promise<GitHubPRRefreshEnqueueResult | false>
  reportVisiblePRRefreshCandidates: (args: {
    candidates: GitHubPRRefreshCandidate[]
    generation: number
  }) => Promise<boolean>
  onPRRefreshEvent: (callback: (event: GitHubPRRefreshEvent) => void) => () => void
  prCommitFiles: (
    args: GitHubRepoSelectorArgs & {
      prNumber: number
      prRepo: GitHubOwnerRepo & { host: string }
      commitOid: string
    }
  ) => Promise<GitHubPRCommitFiles>
  prFileContents: (
    args: PullRequestArgs & {
      path: string
      oldPath?: string
      status: GitHubPRFile['status']
      headSha: string
      baseSha: string
    }
  ) => Promise<GitHubPRFileContents>
  prChecks: (
    args: PullRequestArgs & {
      headSha?: string
      noCache?: boolean
      /** Refresh or a check action: a user act that may start a stopped WSL distro. */
      wakeWslDistro?: boolean
      userRefresh?: boolean
    }
  ) => Promise<PRCheckDetail[]>
  prCheckDetails: (
    args: PullRequestRepoArgs & {
      checkRunId?: number
      workflowRunId?: number
      checkName?: string
      url?: string | null
      wakeWslDistro?: boolean
    }
  ) => Promise<PRCheckRunDetails | null>
  rerunPRChecks: (
    args: PullRequestArgs & {
      headSha?: string
      failedOnly?: boolean
    }
  ) => Promise<GitHubRerunPRChecksResult>
  prComments: (
    args: PullRequestRepoArgs & {
      prNumber: number
      noCache?: boolean
    }
  ) => Promise<PRComment[]>
  setPRCommentReaction: (
    args: PullRequestRepoArgs & {
      reactionSubjectId: string
      content: GitHubReactionContent
      reacted: boolean
    }
  ) => Promise<boolean>
  resolveReviewThread: (
    args: PullRequestRepoArgs & {
      threadId: string
      resolve: boolean
    }
  ) => Promise<boolean>
  setPRFileViewed: (
    args: PullRequestArgs & {
      expectedGhAccount?: GhAccountBinding | null
      pullRequestId: string
      path: string
      viewed: boolean
    }
  ) => Promise<boolean>
  updatePRTitle: (
    args: RepoPathArgs & {
      prNumber: number
      title: string
      prRepo?: GitHubOwnerRepo | null
    }
  ) => Promise<boolean>
  mergePR: (
    args: PullRequestArgs & {
      method?: 'merge' | 'squash' | 'rebase'
      /** The PR head the user reviewed; the merge is refused if GitHub's head moved past it. */
      expectedHeadSha?: string | null
    }
  ) => Promise<PullRequestMutationResult>
  setPRAutoMerge: (
    args: PullRequestArgs & {
      enabled: boolean
      method?: 'merge' | 'squash' | 'rebase'
    }
  ) => Promise<PullRequestMutationResult>
  updatePRState: (
    args: PullRequestArgs & {
      updates: { state: 'open' | 'closed' }
    }
  ) => Promise<PullRequestMutationResult>
  markPRReadyForReview: (args: PullRequestArgs) => Promise<PullRequestMutationResult>
  markPRDraft: (args: PullRequestArgs) => Promise<PullRequestMutationResult>
  submitPRReview: (
    args: PullRequestArgs & {
      event: GitHubPRReviewEvent
      body?: string
      commitId?: string
      comments?: GitHubPRReviewDraftComment[]
    }
  ) => Promise<PullRequestMutationResult>
  requestPRReviewers: (args: PullRequestReviewersArgs) => Promise<PullRequestMutationResult>
  removePRReviewers: (args: PullRequestReviewersArgs) => Promise<PullRequestMutationResult>
  addPRReviewCommentReply: (
    args: PullRequestArgs & {
      commentId: number
      body: string
      threadId?: string
      path?: string
      line?: number
    }
  ) => Promise<GitHubCommentResult>
  addPRReviewComment: (
    args: GitHubPRReviewCommentInput & {
      repoId?: string
      sourceContext?: TaskSourceContext | null
    }
  ) => Promise<GitHubCommentResult>
  checkMioStarred: () => Promise<boolean | null>
  starMio: (source: AppStarSource) => Promise<boolean>
  /** Quota-exempt; cached for 30s unless force is true. */
  rateLimit: (args?: { force?: boolean }) => Promise<GetRateLimitResult>
  /** Detects missing scopes and shell tokens shadowing keyring credentials. */
  diagnoseAuth: (args?: { host?: string }) => Promise<GhAuthDiagnostic>
}
