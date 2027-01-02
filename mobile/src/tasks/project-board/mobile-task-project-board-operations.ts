import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { githubPrRepoSlugSchema } from '../../source-control/review/github-operations/github-pr-read-reply-schema'
import {
  taskProjectAccessibleListSchema,
  taskProjectAssignableUserListSchema,
  taskProjectCommentMutationSchema,
  taskProjectCommentWriteSchema,
  taskProjectIssueTypeListSchema,
  taskProjectLabelListSchema,
  taskProjectMutationStatusSchema,
  taskProjectRefSchema,
  taskProjectRowDetailSchema,
  taskProjectViewListSchema,
  taskProjectViewTableSchema
} from './task-project-board-reply-schema'

// Project callers interpret accepted ok/error envelopes; policy handles refusal and malformed-envelope errors.
// Reuse plain PR operations where method and acceptance match, regardless of extra prRepo parameters.

export const githubProjectListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.accessible-list',
  method: 'github.project.listAccessible',
  read: rpcResultVariant('github-project-list', taskProjectAccessibleListSchema)
})

export const githubProjectViewListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.view-list',
  method: 'github.project.listViews',
  read: rpcResultVariant('github-project-views', taskProjectViewListSchema)
})

export const githubProjectViewTableRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.view-table',
  method: 'github.project.viewTable',
  read: rpcResultVariant('github-project-table', taskProjectViewTableSchema)
})

export const githubProjectRefResolve = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.resolve-ref',
  method: 'github.project.resolveRef',
  read: rpcResultVariant('github-project-ref', taskProjectRefSchema)
})

export const githubProjectRowDetailRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.row-details',
  method: 'github.project.workItemDetailsBySlug',
  read: rpcResultVariant('github-project-row-details', taskProjectRowDetailSchema)
})

export const githubProjectLabelListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.repo-labels',
  method: 'github.project.listLabelsBySlug',
  read: rpcResultVariant('github-project-labels', taskProjectLabelListSchema)
})

export const githubProjectAssignableUserListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.assignable-users',
  method: 'github.project.listAssignableUsersBySlug',
  read: rpcResultVariant('github-project-assignable-users', taskProjectAssignableUserListSchema)
})

export const githubProjectIssueTypeListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.issue-types',
  method: 'github.project.listIssueTypesBySlug',
  read: rpcResultVariant('github-project-issue-types', taskProjectIssueTypeListSchema)
})

// Both editors read ok unguarded; reject null envelopes as incompatible replies before either property access.
export const githubProjectIssueUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.update-issue',
  method: 'github.project.updateIssueBySlug',
  read: rpcResultVariant('github-project-updated-issue', taskProjectMutationStatusSchema)
})

export const githubProjectPullRequestUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.update-pull-request',
  method: 'github.project.updatePullRequestBySlug',
  read: rpcResultVariant('github-project-updated-pull-request', taskProjectMutationStatusSchema)
})

export const githubProjectIssueTypeUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.update-issue-type',
  method: 'github.project.updateIssueTypeBySlug',
  read: rpcResultVariant('github-project-updated-issue-type', taskProjectMutationStatusSchema)
})

export const githubProjectFieldUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.update-item-field',
  method: 'github.project.updateItemField',
  read: rpcResultVariant('github-project-updated-field', taskProjectMutationStatusSchema)
})

export const githubProjectFieldClear = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.clear-item-field',
  method: 'github.project.clearItemField',
  read: rpcResultVariant('github-project-cleared-field', taskProjectMutationStatusSchema)
})

export const githubProjectCommentWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.add-issue-comment',
  method: 'github.project.addIssueCommentBySlug',
  read: rpcResultVariant('github-project-issue-comment', taskProjectCommentWriteSchema)
})

export const githubProjectCommentUpdate = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.update-issue-comment',
  method: 'github.project.updateIssueCommentBySlug',
  read: rpcResultVariant('github-project-updated-comment', taskProjectCommentMutationSchema)
})

export const githubProjectCommentDelete = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project.delete-issue-comment',
  method: 'github.project.deleteIssueCommentBySlug',
  read: rpcResultVariant('github-project-deleted-comment', taskProjectCommentMutationSchema)
})

// Board slug reads must distinguish no slug from failure for retry; Smart paste can skip refusal. Both share the session schema.
export const githubProjectRepoSlugRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.project-repo-slug',
  method: 'github.repoSlug',
  read: rpcResultVariant('repo-slug', githubPrRepoSlugSchema)
})
