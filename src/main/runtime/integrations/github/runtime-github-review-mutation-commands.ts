import type { GhAccountBinding } from '../../../../shared/github/accounts/account-binding'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../../shared/github/repositories/repository-identity'
import type { GitHubPullRequestStateUpdate } from '../../../../shared/work-items/issue-mutation-types'
import type { GitHubReactionContent } from '../../../../shared/github/comments/comment-types'
import type {
  GitHubPRReviewDraftComment,
  GitHubPRReviewEvent
} from '../../../../shared/github/pull-requests/pull-request-types'
import type { RuntimeGitHubCommandDeps, LocalGitArgs } from './runtime-github-command-deps'
import { mergePR } from '../../../github/client/merge/merge-pr'
import { markPRDraft, markPRReadyForReview } from '../../../github/client/update/pr-ready'
import { removePRReviewers, requestPRReviewers } from '../../../github/client/update/pr-reviewers'
import { rerunPRChecks } from '../../../github/client/check/rerun-pr-checks'
import { resolveReviewThread } from '../../../github/client/update/resolve-review-thread'
import { setPRAutoMerge } from '../../../github/client/merge/pr-auto-merge'
import { setPRCommentReaction } from '../../../github/client/update/pr-comment-reaction'
import { setPRFileViewed } from '../../../github/client/update/pr-file-viewed'
import { submitPRReview } from '../../../github/client/create/submit-pr-review'
import { updatePRDetails, updatePRTitle } from '../../../github/client/update/pr-details'
import { updatePRState } from '../../../github/client/update/pr-state'
import { getRepoRoutingConnectionId } from '../../../../shared/execution-host/execution-host'

export class RuntimeGitHubReviewMutationCommands {
  constructor(private readonly deps: RuntimeGitHubCommandDeps) {}

  private async runForRepo<T>(
    repoSelector: string,
    operation: (
      repoPath: string,
      connectionId: ReturnType<typeof getRepoRoutingConnectionId>,
      localGitArgs: LocalGitArgs
    ) => Promise<T>
  ): Promise<T> {
    const repo = await this.deps.resolveRepo(repoSelector)
    return operation(repo.path, getRepoRoutingConnectionId(repo), this.deps.getLocalGitArgs(repo))
  }

  private runForPullRequest<T>(
    repoSelector: string,
    prRepo: GitHubOwnerRepo | null | undefined,
    operation: (
      repoPath: string,
      connectionId: ReturnType<typeof getRepoRoutingConnectionId>,
      prRepo: GitHubOwnerRepo | null,
      localGitOptions?: LocalGitArgs[0]
    ) => Promise<T>
  ): Promise<T> {
    return this.runForRepo(repoSelector, (repoPath, connectionId, localGitArgs) =>
      operation(repoPath, connectionId, prRepo ?? null, ...localGitArgs)
    )
  }

  async rerunRepoPRChecks(
    repoSelector: string,
    prNumber: number,
    options?: { headSha?: string; failedOnly?: boolean; prRepo?: GitHubOwnerRepo | null }
  ): Promise<Awaited<ReturnType<typeof rerunPRChecks>>> {
    return this.runForRepo(repoSelector, (repoPath, connectionId, localGitArgs) =>
      rerunPRChecks(repoPath, prNumber, options, connectionId, ...localGitArgs)
    )
  }

  async setRepoPRCommentReaction(
    repoSelector: string,
    reactionSubjectId: string,
    content: GitHubReactionContent,
    reacted: boolean,
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof setPRCommentReaction>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      setPRCommentReaction(repoPath, reactionSubjectId, content, reacted, ...target)
    )
  }

  async resolveRepoReviewThread(
    repoSelector: string,
    threadId: string,
    resolve: boolean,
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof resolveReviewThread>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      resolveReviewThread(repoPath, threadId, resolve, ...target)
    )
  }

  async setRepoPRFileViewed(
    repoSelector: string,
    args: {
      prRepo?: GitHubOwnerRepo | null
      pullRequestId: string
      path: string
      viewed: boolean
      expectedGhAccount?: GhAccountBinding | null
    }
  ): Promise<Awaited<ReturnType<typeof setPRFileViewed>>> {
    return this.runForRepo(repoSelector, (repoPath, connectionId, localGitArgs) =>
      setPRFileViewed({ repoPath, connectionId, localGitOptions: localGitArgs[0], ...args })
    )
  }

  async updateRepoPRTitle(
    repoSelector: string,
    prNumber: number,
    title: string,
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof updatePRTitle>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      updatePRTitle(repoPath, prNumber, title, ...target)
    )
  }

  async updateRepoPRDetails(
    repoSelector: string,
    prNumber: number,
    updates: { title?: string; body?: string },
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof updatePRDetails>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      updatePRDetails(repoPath, prNumber, updates, ...target)
    )
  }

  async mergeRepoPR(
    repoSelector: string,
    prNumber: number,
    method?: 'merge' | 'squash' | 'rebase',
    prRepo?: GitHubOwnerRepo | null,
    expectedHeadSha?: string | null
  ): Promise<Awaited<ReturnType<typeof mergePR>>> {
    return this.runForRepo(repoSelector, (repoPath, connectionId, localGitArgs) =>
      mergePR(
        repoPath,
        prNumber,
        method,
        connectionId,
        prRepo ?? null,
        expectedHeadSha ?? null,
        ...localGitArgs
      )
    )
  }

  async setRepoPRAutoMerge(
    repoSelector: string,
    prNumber: number,
    enabled: boolean,
    method?: 'merge' | 'squash' | 'rebase',
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof setPRAutoMerge>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      setPRAutoMerge(repoPath, prNumber, enabled, method, ...target)
    )
  }

  async markRepoPRReadyForReview(
    repoSelector: string,
    prNumber: number,
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof markPRReadyForReview>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      markPRReadyForReview(repoPath, prNumber, ...target)
    )
  }

  async markRepoPRDraft(
    repoSelector: string,
    prNumber: number,
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof markPRDraft>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      markPRDraft(repoPath, prNumber, ...target)
    )
  }

  async submitRepoPRReview(
    repoSelector: string,
    prNumber: number,
    event: GitHubPRReviewEvent,
    body: string,
    prRepo?: GitHubOwnerRepo | null,
    review?: { commitId?: string; comments?: GitHubPRReviewDraftComment[] }
  ): Promise<Awaited<ReturnType<typeof submitPRReview>>> {
    return this.runForRepo(repoSelector, (repoPath, connectionId, localGitArgs) =>
      submitPRReview(
        repoPath,
        prNumber,
        event,
        body,
        connectionId,
        prRepo ?? null,
        localGitArgs[0],
        review
      )
    )
  }

  async updateRepoPRState(
    repoSelector: string,
    prNumber: number,
    updates: GitHubPullRequestStateUpdate,
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof updatePRState>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      updatePRState(repoPath, prNumber, updates, ...target)
    )
  }

  async requestRepoPRReviewers(
    repoSelector: string,
    prNumber: number,
    reviewers: string[],
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof requestPRReviewers>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      requestPRReviewers(repoPath, prNumber, reviewers, ...target)
    )
  }

  async removeRepoPRReviewers(
    repoSelector: string,
    prNumber: number,
    reviewers: string[],
    prRepo?: GitHubOwnerRepo | null
  ): Promise<Awaited<ReturnType<typeof removePRReviewers>>> {
    return this.runForPullRequest(repoSelector, prRepo, (repoPath, ...target) =>
      removePRReviewers(repoPath, prNumber, reviewers, ...target)
    )
  }
}
