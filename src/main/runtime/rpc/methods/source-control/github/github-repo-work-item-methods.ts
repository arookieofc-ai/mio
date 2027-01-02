import { hostQualifiedRepoSelector } from '../../../../workspaces/catalog/runtime-repo-selector'
import { workspaceMethod } from '../../method-by-permission'
import {
  GitHubRepoIssueSource,
  RepoLabelsParams,
  RepoSelector,
  RepoWithGitHubAccountExpectation
} from '../../../../../../shared/rpc-contract/github/github-repo-target-params'
import {
  IssuesList,
  RateLimit,
  WorkItem,
  WorkItemByOwnerRepo,
  WorkItemDetails,
  WorkItemsCount,
  WorkItemsList,
  WorkItemsListBatch
} from '../../../../../../shared/rpc-contract/github/github-repo-work-item-params'

export const GITHUB_REPO_WORK_ITEM_METHODS = [
  workspaceMethod('github.repoSlug', RepoSelector, async (params, { runtime }) =>
    runtime.getRepoSlug(params.repo)
  ),
  workspaceMethod('github.repoUpstream', RepoSelector, async (params, { runtime }) =>
    runtime.getRepoUpstream(params.repo)
  ),
  workspaceMethod('github.repoIssueSource', GitHubRepoIssueSource, async (params, { runtime }) =>
    runtime.getRepoIssueSource(
      hostQualifiedRepoSelector(params.repo, params.repoHostId),
      params.preference
    )
  ),
  workspaceMethod('github.rateLimit', RateLimit, async (params, { runtime }) =>
    runtime.getGitHubRateLimit(params)
  ),
  workspaceMethod('github.listWorkItems', WorkItemsList, async (params, { runtime }) =>
    runtime.listRepoWorkItems(
      params.repo,
      params.limit,
      params.query,
      params.page,
      params.noCache,
      { wakeWslDistro: params.wakeWslDistro }
    )
  ),
  workspaceMethod('github.listWorkItemsBatch', WorkItemsListBatch, async (params, { runtime }) =>
    runtime.listRepoWorkItemsBatch(
      params.repo,
      params.queries,
      params.limit,
      params.page,
      params.noCache,
      { wakeWslDistro: params.wakeWslDistro }
    )
  ),
  workspaceMethod('github.listIssues', IssuesList, async (params, { runtime }) =>
    runtime.listRepoIssues(params.repo, params.limit)
  ),
  workspaceMethod('github.countWorkItems', WorkItemsCount, async (params, { runtime }) =>
    runtime.countRepoWorkItems(params.repo, params.query, { wakeWslDistro: params.wakeWslDistro })
  ),
  workspaceMethod('github.listLabels', RepoLabelsParams, async (params, { runtime }) =>
    runtime.listRepoLabels(
      params.repo,
      params.ownerRepo,
      params.expectedGhAccount,
      params.includeColors
    )
  ),
  workspaceMethod(
    'github.listAssignableUsers',
    RepoWithGitHubAccountExpectation,
    async (params, { runtime }) =>
      params.expectedGhAccount !== undefined
        ? runtime.listRepoAssignableUsers(params.repo, params.ownerRepo, params.expectedGhAccount)
        : runtime.listRepoAssignableUsers(
            params.repo,
            ...(params.ownerRepo ? ([params.ownerRepo] as const) : ([] as const))
          )
  ),
  workspaceMethod('github.workItem', WorkItem, async (params, { runtime }) =>
    runtime.getRepoWorkItem(params.repo, params.number, params.type)
  ),
  workspaceMethod('github.workItemByOwnerRepo', WorkItemByOwnerRepo, async (params, { runtime }) =>
    runtime.getRepoWorkItemByOwnerRepo(
      params.repo,
      {
        owner: params.owner,
        repo: params.ownerRepo,
        ...(params.host ? { host: params.host } : {})
      },
      params.number,
      params.type,
      { preview: params.preview === true }
    )
  ),
  workspaceMethod('github.workItemDetails', WorkItemDetails, async (params, { runtime }) => {
    if (params.expectedGhAccount !== undefined) {
      return runtime.getRepoWorkItemDetails(
        params.repo,
        params.number,
        params.type,
        params.ownerRepo,
        params.canonical,
        params.expectedGhAccount
      )
    }
    if (params.canonical !== undefined) {
      return runtime.getRepoWorkItemDetails(
        params.repo,
        params.number,
        params.type,
        params.ownerRepo,
        params.canonical
      )
    }
    if (params.ownerRepo) {
      return runtime.getRepoWorkItemDetails(
        params.repo,
        params.number,
        params.type,
        params.ownerRepo
      )
    }
    return runtime.getRepoWorkItemDetails(params.repo, params.number, params.type)
  })
]
