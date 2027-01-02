import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  linearCommentWrittenSchema,
  taskCommentWrittenSchema
} from './task-item-comment-reply-schema'
import { githubPrMutationConfirmationSchema as reviewThreadResolvedSchema } from '../../source-control/review/github-operations/github-pr-mutation-reply-schema'

// Accepted comment envelopes may fail in-band; callers keep provider-specific fallback copy.

const taskCommentWrittenReader = rpcResultVariant('task-comment-written', taskCommentWrittenSchema)

export const githubIssueCommentWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'github.add-issue-comment',
  method: 'github.addIssueComment',
  read: taskCommentWrittenReader
})

export const githubReviewCommentWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'github.add-pr-review-comment',
  method: 'github.addPRReviewComment',
  read: taskCommentWrittenReader
})

export const githubReviewCommentReplyWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'github.add-pr-review-comment-reply',
  method: 'github.addPRReviewCommentReply',
  read: taskCommentWrittenReader
})

export const gitlabIssueCommentWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.add-issue-comment',
  method: 'gitlab.addIssueComment',
  read: taskCommentWrittenReader
})

export const gitlabMergeRequestCommentWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.add-mr-comment',
  method: 'gitlab.addMRComment',
  read: taskCommentWrittenReader
})

export const linearIssueCommentWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.add-issue-comment',
  method: 'linear.addIssueComment',
  read: rpcResultVariant('linear-comment-written', linearCommentWrittenSchema)
})

// Thread toggles acknowledge with true; any other reply means the write did not happen.
export const githubReviewThreadResolve = deferredRpc.requireResultOrThrowMessage({
  name: 'github.resolve-review-thread',
  method: 'github.resolveReviewThread',
  read: rpcResultVariant('github-review-thread-resolved', reviewThreadResolvedSchema)
})
