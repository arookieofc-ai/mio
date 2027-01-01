import { z } from 'zod'
import { RepoSelector, RepoWithGitHubTarget, SlugRepo } from './github-repo-target-params'
import { requiredString } from '../rpc-param-primitives'
import { IssueUpdate } from './github-issue-update-params'
import { lazyZodExtender, lazyZodSchema } from '../../schema/lazy-zod-schema'

export const Issue = lazyZodSchema(() =>
  RepoWithGitHubTarget.extend({ number: z.number().int().positive() })
)

const extendRepoSelector = lazyZodExtender(() => RepoSelector)

export const CreateIssue = extendRepoSelector(() => ({
  title: requiredString('Missing title'),
  body: z.string(),
  labels: z.array(z.string()).optional(),
  assignees: z.array(z.string()).optional()
}))

export const UpdateIssue = extendRepoSelector(() => ({
  ownerRepo: SlugRepo.optional(),
  number: z.number().int().positive(),
  updates: IssueUpdate
}))

export const IssueComment = extendRepoSelector(() => ({
  number: z.number().int().positive(),
  body: requiredString('Comment body required'),
  type: z.enum(['issue', 'pr']).optional(),
  prRepo: SlugRepo.nullable().optional()
}))
