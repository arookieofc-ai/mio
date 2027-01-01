import { z } from 'zod'
import { RepoSelector, SlugRepo } from './github-repo-target-params'
import { OptionalString, requiredString } from '../rpc-param-primitives'
import { FullGitObjectId } from '../source-control/git-params'
import { lazyZodExtender, lazyZodSchema } from '../../schema/lazy-zod-schema'

const extendRepoSelector = lazyZodExtender(() => RepoSelector)

export const UpdatePrTitle = extendRepoSelector(() => ({
  prNumber: z.number().int().positive(),
  title: requiredString('Missing title'),
  prRepo: SlugRepo.nullable().optional()
}))

export const UpdatePr = extendRepoSelector(() => ({
  prNumber: z.number().int().positive(),
  updates: z.object({
    title: OptionalString,
    body: z.string().optional()
  }),
  prRepo: SlugRepo.nullable().optional()
}))

/** `expectedHeadSha`: the PR head the client reviewed; older hosts drop it and merge unfenced. */
export const MergePr = extendRepoSelector(() => ({
  prNumber: z.number().int().positive(),
  method: z.enum(['merge', 'squash', 'rebase']).optional(),
  prRepo: SlugRepo.nullable().optional(),
  expectedHeadSha: FullGitObjectId.transform((sha) => sha.toLowerCase())
    .nullable()
    .optional()
}))

export const SetPrAutoMerge = extendRepoSelector(() => ({
  prNumber: z.number().int().positive(),
  enabled: z.boolean(),
  method: z.enum(['merge', 'squash', 'rebase']).optional(),
  prRepo: SlugRepo.nullable().optional()
}))

function pullRequestTarget() {
  return RepoSelector.extend({
    prNumber: z.number().int().positive(),
    prRepo: SlugRepo.nullable().optional()
  })
}

export const UpdatePrState = lazyZodSchema(() =>
  pullRequestTarget().extend({
    updates: z.object({
      state: z.enum(['open', 'closed'])
    })
  })
)

export const MarkPrReadyForReview = lazyZodSchema(pullRequestTarget)

export const MarkPrDraft = lazyZodSchema(pullRequestTarget)

function pullRequestReviewers() {
  return pullRequestTarget().extend({
    reviewers: z.array(z.string()).min(1)
  })
}

export const RequestPrReviewers = lazyZodSchema(pullRequestReviewers)

export const RemovePrReviewers = lazyZodSchema(pullRequestReviewers)

export const PRReviewComment = lazyZodSchema(() =>
  pullRequestTarget().extend({
    commitId: requiredString('Missing PR head SHA'),
    path: requiredString('File path required'),
    line: z.number().int().positive(),
    startLine: z.number().int().positive().optional(),
    side: z.enum(['LEFT', 'RIGHT']).optional(),
    body: requiredString('Comment body required')
  })
)

export const PRReviewCommentReply = extendRepoSelector(() => ({
  prNumber: z.number().int().positive(),
  commentId: z.number().int().positive(),
  body: requiredString('Comment body required'),
  threadId: OptionalString,
  path: OptionalString,
  line: z.number().int().positive().optional(),
  prRepo: SlugRepo.nullable().optional()
}))

export const SubmitPrReview = lazyZodSchema(() =>
  pullRequestTarget().extend({
    event: z.enum(['APPROVE', 'REQUEST_CHANGES', 'COMMENT']),
    body: z.string().optional(),
    commitId: requiredString('Missing PR head SHA').optional(),
    comments: z
      .array(
        z.object({
          path: requiredString('File path required'),
          line: z.number().int().positive(),
          side: z.enum(['LEFT', 'RIGHT']),
          startLine: z.number().int().positive().optional(),
          body: requiredString('Comment body required')
        })
      )
      .optional()
  })
)
