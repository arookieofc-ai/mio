import type { GitHubWorkItem } from '../../../../src/shared/github/work-items/work-item-types'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { SendRequestOptions } from '../../transport/rpc/unvalidated-rpc-request-port'
import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { githubPrRepoSlugSchema } from '../../source-control/review/github-operations/github-pr-read-reply-schema'
import {
  taskGitHubWorkItemListBatchSchema,
  taskGitHubWorkItemListSchema,
  taskGitLabWorkItemListSchema,
  taskLinearIssueListSchema,
  taskWorkItemLookupSchema
} from './task-source-search-reply-schema'

export const githubWorkItemSearchRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.work-item-search',
  method: 'github.listWorkItems',
  read: rpcResultVariant('github-work-items', taskGitHubWorkItemListSchema)
})

export const githubWorkItemSearchBatchRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.work-item-search-batch',
  method: 'github.listWorkItemsBatch',
  read: rpcResultVariant('github-work-items-batch', taskGitHubWorkItemListBatchSchema)
})

export const gitlabWorkItemSearchRead = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.work-item-search',
  method: 'gitlab.listWorkItems',
  read: rpcResultVariant('gitlab-work-items', taskGitLabWorkItemListSchema)
})

// Linear search/list share a reader accepting both bare arrays and items envelopes.
const linearIssueReader = rpcResultVariant('linear-issues', taskLinearIssueListSchema)

export const linearIssueSearchRead = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.issue-search',
  method: 'linear.searchIssues',
  read: linearIssueReader
})

export const linearAssignedIssueListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.assigned-issue-list',
  method: 'linear.listIssues',
  read: linearIssueReader
})

// Skip refused repo slug reads so transient/stopped-WSL refusals retry; inspect method_not_found to retire the probe host-wide.
export const githubRepoSlugRead = deferredRpc.successOrSkip({
  name: 'github.repo-slug-or-skip',
  method: 'github.repoSlug',
  read: rpcResultVariant('repo-slug', githubPrRepoSlugSchema)
})

export const githubWorkItemByNumberRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.work-item-by-number',
  method: 'github.workItem',
  read: rpcResultVariant('github-work-item', taskWorkItemLookupSchema)
})

export async function readGitHubWorkItemByNumber(
  client: RpcClient,
  params: { repo: string; number: number; type?: 'issue' | 'pr' },
  // A rest tuple keeps the request's recorded arity when no options are given.
  ...options: [SendRequestOptions?]
): Promise<GitHubWorkItem | null> {
  const reply = await githubWorkItemByNumberRead.request(client, params, ...options)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the lookup decodes the same `workItemRow`, so the assertion only fills in members the row omits, each read through a guard or interpolated as text; what the schema adds is that a non-object payload is now a named incompatible reply rather than a spread over a string.
  return githubWorkItemByNumberRead.interpret(reply) as GitHubWorkItem | null
}

export const githubWorkItemBySlugRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.work-item-by-owner-repo',
  method: 'github.workItemByOwnerRepo',
  read: rpcResultVariant('github-work-item', taskWorkItemLookupSchema)
})

export const gitlabWorkItemByPathRead = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.work-item-by-path',
  method: 'gitlab.workItemByPath',
  read: rpcResultVariant('gitlab-work-item', taskWorkItemLookupSchema)
})
