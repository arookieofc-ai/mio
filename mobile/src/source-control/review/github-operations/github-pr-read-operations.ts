import { deferredRpc } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import { githubPrCheckDetailsSchema } from './github-pr-check-reply-schema'
import {
  assignableUsersSchema,
  prChecksSchema,
  prCommentsSchema
} from './github-pr-entity-reply-schema'
import {
  githubPrForBranchSchema,
  githubPrRepoSlugSchema,
  githubWorkItemDetailsSchema,
  hostedReviewForBranchSchema
} from './github-pr-read-reply-schema'

// Separate container decode failures from valid null absence; preserve host in-band errors for the sidebar.

/** Whether the worktree's repo has a GitHub remote, which gates the dedicated PR-view icon. */
export const githubPrRepoSlugRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-repo-slug',
  method: 'github.repoSlug',
  read: rpcResultVariant('pr-repo-slug', githubPrRepoSlugSchema)
})

export const hostedReviewBranchLookupRead = deferredRpc.requireResultOrThrowMessage({
  name: 'hostedReview.for-branch',
  method: 'hostedReview.forBranch',
  read: rpcResultVariant('hosted-review-for-branch', hostedReviewForBranchSchema)
})

/**
 * The one read whose value is an outcome rather than an entity: a host that could not reach GitHub
 * answers in-band with `kind: 'upstream-error'` and its own message, which the sidebar has always
 * surfaced. The reader decodes that arm instead of throwing it, so the message survives a decode
 * that cannot carry one; `resolveGithubPrForBranchOutcome` at the call site is what turns it into
 * the error.
 */
export const githubPrForBranchRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-for-branch',
  method: 'github.prForBranch',
  read: rpcResultVariant('pr-for-branch', githubPrForBranchSchema)
})

export const githubPrWorkItemDetailsRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-work-item-details',
  method: 'github.workItemDetails',
  read: rpcResultVariant('pr-work-item-details', githubWorkItemDetailsSchema)
})

export const githubPrChecksRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-checks',
  method: 'github.prChecks',
  read: rpcResultVariant('pr-checks', prChecksSchema)
})

export const githubPrCheckDetailsRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-check-details',
  method: 'github.prCheckDetails',
  read: rpcResultVariant('pr-check-run-details', githubPrCheckDetailsSchema)
})

export const githubPrAssignableUsersRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-assignable-users',
  method: 'github.listAssignableUsers',
  read: rpcResultVariant('pr-assignable-users', assignableUsersSchema)
})

/** The PR's conversation and review threads alone: what a comment write changes. */
export const githubPrCommentsRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.pr-comments',
  method: 'github.prComments',
  read: rpcResultVariant('pr-comments', prCommentsSchema)
})
