import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  githubPullRequestChecksSchema,
  githubPullRequestFileContentsSchema,
  githubPullRequestMergeSchema,
  hostedIssueCreatedSchema,
  linearIssueCreatedSchema,
  linearIssueUpdatedSchema,
  taskItemMutationSchema
} from './task-item-state-reply-schema'
import { githubPrMutationConfirmationSchema as taskMutationConfirmationSchema } from '../../source-control/review/github-operations/github-pr-mutation-reply-schema'

// Preserve lost mutation replies as transport rejections; a missing answer does not prove host failure.

// Writes share the ok/error envelope convention; refusal fallback copy stays with each caller.
const taskItemMutationReader = rpcResultVariant('task-item-mutation', taskItemMutationSchema)

export const githubIssueCreate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.create-issue',
  method: 'github.createIssue',
  read: rpcResultVariant('github-created-issue', hostedIssueCreatedSchema)
})

export const gitlabIssueCreate = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.create-issue',
  method: 'gitlab.createIssue',
  read: rpcResultVariant('gitlab-created-issue', hostedIssueCreatedSchema)
})

export const linearIssueCreate = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.create-issue',
  method: 'linear.createIssue',
  read: rpcResultVariant('linear-created-issue', linearIssueCreatedSchema)
})

export const githubIssueUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.update-issue',
  method: 'github.updateIssue',
  read: taskItemMutationReader
})

export const githubPullRequestUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.update-pull-request',
  method: 'github.updatePR',
  read: taskItemMutationReader
})

export const githubPullRequestStateUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.update-pull-request-state',
  method: 'github.updatePRState',
  read: taskItemMutationReader
})

export const gitlabIssueUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.update-issue',
  method: 'gitlab.updateIssue',
  read: taskItemMutationReader
})

export const gitlabMergeRequestUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.update-merge-request',
  method: 'gitlab.updateMR',
  read: taskItemMutationReader
})

export const gitlabMergeRequestStateUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.update-merge-request-state',
  method: 'gitlab.updateMRState',
  read: taskItemMutationReader
})

export const linearIssueUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.update-issue',
  method: 'linear.updateIssue',
  read: rpcResultVariant('linear-updated-issue', linearIssueUpdatedSchema)
})

export const githubReviewerRequest = deferredRpc.requireResultOrThrowMessage({
  name: 'github.request-pr-reviewers',
  method: 'github.requestPRReviewers',
  read: taskItemMutationReader
})

export const githubPullRequestChecksRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-checks',
  method: 'github.prChecks',
  read: rpcResultVariant('github-pr-checks', githubPullRequestChecksSchema)
})

export const githubPullRequestChecksRerun = deferredRpc.requireResultOrThrowMessage({
  name: 'github.rerun-pr-checks',
  method: 'github.rerunPRChecks',
  read: taskItemMutationReader
})

export const githubPullRequestFileContentsRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-file-contents',
  method: 'github.prFileContents',
  read: rpcResultVariant('github-pr-file-contents', githubPullRequestFileContentsSchema)
})

export const githubPullRequestFileViewedWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'github.set-pr-file-viewed',
  method: 'github.setPRFileViewed',
  read: rpcResultVariant('github-pr-file-viewed', taskMutationConfirmationSchema)
})

export const githubPullRequestMerge = deferredRpc.requireResultOrThrowMessage({
  name: 'github.merge-pull-request',
  method: 'github.mergePR',
  read: rpcResultVariant('github-pull-request-merge', githubPullRequestMergeSchema)
})

export const gitlabMergeRequestMerge = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.merge-merge-request',
  method: 'gitlab.mergeMR',
  read: taskItemMutationReader
})
