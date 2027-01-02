import { z } from 'zod'
import { lazyZodExtender, lazyZodSchema } from '../../schema/lazy-zod-schema'
import type { GitHubPRRefreshReason } from '../../github/pull-requests/refresh/pull-request-refresh-types'
import { OptionalGhAccountExpectation, RepoSelector, SlugRepo } from './github-repo-target-params'
import { OptionalBoolean, OptionalString, requiredString } from '../rpc-param-primitives'
import { FullGitObjectId } from '../source-control/git-core-params'

export const OptionalPRRefreshReason = lazyZodSchema(() =>
  z
    .unknown()
    .optional()
    .transform((value): GitHubPRRefreshReason | undefined => {
      return value === 'visible' ||
        value === 'active' ||
        value === 'post-push' ||
        value === 'manual' ||
        value === 'swr'
        ? value
        : undefined
    })
)

const extendRepoSelector = lazyZodExtender(() => RepoSelector)

export const PrForBranch = extendRepoSelector(() => ({
  branch: requiredString('Missing branch'),
  reason: OptionalPRRefreshReason,
  userRefresh: z.boolean().optional(),
  acceptRevalidationOnly: z.boolean().optional(),
  selected: z.boolean().optional(),
  linkedPRNumber: z.number().int().positive().nullable().optional(),
  linkedPRUrl: z.string().max(4096).optional(),
  fallbackPRNumber: z.number().int().positive().nullable().optional(),
  acceptMergedFallbackPR: z.boolean().optional(),
  currentHeadOid: z.string().nullable().optional()
}))

export const PullRequest = extendRepoSelector(() => ({
  prNumber: z.number().int().positive(),
  noCache: z.boolean().optional(),
  prRepo: SlugRepo.nullable().optional()
}))

export const PRCommentReaction = extendRepoSelector(() => ({
  reactionSubjectId: requiredString('Missing reaction subject ID'),
  content: z.enum(['+1', '-1', 'laugh', 'confused', 'heart', 'hooray', 'rocket', 'eyes']),
  reacted: z.boolean(),
  prRepo: SlugRepo.nullable().optional()
}))

const extendPullRequest = lazyZodExtender(() => PullRequest)

export const PullRequestChecks = extendPullRequest(() => ({
  headSha: OptionalString,
  userRefresh: z.boolean().optional(),
  /** `swr`: a client's timer; the host's PR auto-refresh cadence may answer from its last read. */
  reason: OptionalPRRefreshReason,
  wakeWslDistro: OptionalBoolean
}))

export const PullRequestCheckDetails = extendRepoSelector(() => ({
  checkRunId: z.number().int().positive().optional(),
  workflowRunId: z.number().int().positive().optional(),
  checkName: OptionalString,
  url: OptionalString.nullable().optional(),
  prRepo: SlugRepo.nullable().optional(),
  wakeWslDistro: OptionalBoolean
}))

export const RerunPullRequestChecks = extendPullRequest(() => ({
  headSha: OptionalString,
  failedOnly: z.boolean().optional()
}))

export const PullRequestCommitFiles = extendRepoSelector(() => ({
  prNumber: z.number().int().positive(),
  prRepo: SlugRepo.extend({ host: requiredString('Missing GitHub host') }),
  commitOid: FullGitObjectId
}))

export const PullRequestFileContents = extendRepoSelector(() => ({
  prNumber: z.number().int().positive(),
  prRepo: SlugRepo.nullable().optional(),
  path: requiredString('Missing file path'),
  oldPath: OptionalString,
  status: z.enum(['added', 'removed', 'modified', 'renamed', 'copied', 'changed', 'unchanged']),
  headSha: requiredString('Missing head SHA'),
  baseSha: requiredString('Missing base SHA')
}))

export const PullRequestFileViewed = extendRepoSelector(() => ({
  expectedGhAccount: OptionalGhAccountExpectation,
  prRepo: SlugRepo.nullable().optional(),
  pullRequestId: requiredString('Missing pull request ID'),
  path: requiredString('Missing file path'),
  viewed: z.boolean()
}))

export const ReviewThread = extendRepoSelector(() => ({
  prRepo: SlugRepo.nullable().optional(),
  threadId: requiredString('Missing thread ID'),
  resolve: z.boolean()
}))
