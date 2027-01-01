import { workspaceMethod } from '../../method-by-permission'
import {
  MarkPrDraft,
  MarkPrReadyForReview,
  MergePr,
  PRReviewComment,
  PRReviewCommentReply,
  RemovePrReviewers,
  RequestPrReviewers,
  SetPrAutoMerge,
  SubmitPrReview,
  UpdatePr,
  UpdatePrState,
  UpdatePrTitle
} from '../../../../../../shared/rpc-contract/github/github-pull-request-update-params'

export const GITHUB_PULL_REQUEST_UPDATE_METHODS = [
  workspaceMethod('github.updatePRTitle', UpdatePrTitle, async (params, { runtime }) =>
    runtime.updateRepoPRTitle(params.repo, params.prNumber, params.title, params.prRepo ?? null)
  ),
  workspaceMethod('github.updatePR', UpdatePr, async (params, { runtime }) =>
    runtime.updateRepoPRDetails(params.repo, params.prNumber, params.updates, params.prRepo ?? null)
  ),
  workspaceMethod('github.mergePR', MergePr, async (params, { runtime }) =>
    runtime.mergeRepoPR(
      params.repo,
      params.prNumber,
      params.method,
      params.prRepo ?? null,
      params.expectedHeadSha
    )
  ),
  workspaceMethod('github.setPRAutoMerge', SetPrAutoMerge, async (params, { runtime }) =>
    runtime.setRepoPRAutoMerge(
      params.repo,
      params.prNumber,
      params.enabled,
      params.method,
      params.prRepo ?? null
    )
  ),
  workspaceMethod('github.updatePRState', UpdatePrState, async (params, { runtime }) =>
    runtime.updateRepoPRState(params.repo, params.prNumber, params.updates, params.prRepo ?? null)
  ),
  workspaceMethod(
    'github.markPRReadyForReview',
    MarkPrReadyForReview,
    async (params, { runtime }) =>
      runtime.markRepoPRReadyForReview(params.repo, params.prNumber, params.prRepo ?? null)
  ),
  workspaceMethod('github.markPRDraft', MarkPrDraft, async (params, { runtime }) =>
    runtime.markRepoPRDraft(params.repo, params.prNumber, params.prRepo ?? null)
  ),
  workspaceMethod('github.submitPRReview', SubmitPrReview, async (params, { runtime }) =>
    runtime.submitRepoPRReview(
      params.repo,
      params.prNumber,
      params.event,
      params.body ?? '',
      params.prRepo ?? null,
      params.commitId === undefined && params.comments === undefined
        ? undefined
        : { commitId: params.commitId, comments: params.comments }
    )
  ),
  workspaceMethod('github.requestPRReviewers', RequestPrReviewers, async (params, { runtime }) =>
    runtime.requestRepoPRReviewers(
      params.repo,
      params.prNumber,
      params.reviewers,
      params.prRepo ?? null
    )
  ),
  workspaceMethod('github.removePRReviewers', RemovePrReviewers, async (params, { runtime }) =>
    runtime.removeRepoPRReviewers(
      params.repo,
      params.prNumber,
      params.reviewers,
      params.prRepo ?? null
    )
  ),
  workspaceMethod('github.addPRReviewComment', PRReviewComment, async (params, { runtime }) =>
    runtime.addRepoPRReviewComment(params.repo, {
      prNumber: params.prNumber,
      prRepo: params.prRepo ?? null,
      commitId: params.commitId,
      path: params.path,
      line: params.line,
      startLine: params.startLine,
      side: params.side,
      body: params.body
    })
  ),
  workspaceMethod(
    'github.addPRReviewCommentReply',
    PRReviewCommentReply,
    async (params, { runtime }) =>
      runtime.addRepoPRReviewCommentReply(params.repo, {
        prNumber: params.prNumber,
        commentId: params.commentId,
        body: params.body,
        threadId: params.threadId,
        path: params.path,
        line: params.line,
        prRepo: params.prRepo ?? null
      })
  )
]
