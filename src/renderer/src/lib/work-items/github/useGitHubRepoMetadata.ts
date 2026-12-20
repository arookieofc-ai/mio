import { useMemo } from 'react'
import { getTaskSourceCacheScope } from '../../../../../shared/work-items/task-source-context'
import { getGitHubRuntimeRepoId } from '@/lib/work-items/github/github-source-runtime-context'
import { callGitHubTargetOperation } from '@/lib/work-items/github/github-work-item-target-request'
import { useGitHubOperationOwner } from './useGitHubOperationScope'
import { useGitHubWorkItemTarget } from '@/components/github-item-dialog/load-item-details/github-work-item-target-context'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { GitHubAssignableUser } from '../../../../../shared/github/pull-requests/pull-request-types'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../../../shared/github/repositories/repository-identity'
import { githubRepoIdentityKey } from '../../../../../shared/github/repositories/repository-identity-key'
import {
  normalizeGitHubLabelList,
  type GitHubLabelListItem
} from '../../../../../shared/github/work-items/label-colors'
import {
  createMetadataRequestStore,
  type MetadataRequestStore
} from '../metadata/metadata-request-cache'
import { useMetadataListRequest, type MetadataListState } from '../metadata/useMetadataListRequest'

type GitHubMetadataOptions = {
  /** The repo owner's transport; absent reads through this app. */
  target?: RuntimeClientTarget | null
  ownerRepo?: GitHubOwnerRepo | null
}

export type RepoLabelsMetadataState = MetadataListState<string> & {
  labelColors: Record<string, string>
}

export type RepoLabelsMetadataView = MetadataListState<string> & {
  labelColors?: Readonly<Record<string, string>>
}

const ghLabelStore = createMetadataRequestStore<GitHubLabelListItem[]>()
const ghAssigneeStore = createMetadataRequestStore<GitHubAssignableUser[]>()

type GitHubRepoMetadataRequest<T> = {
  store: MetadataRequestStore<T[]>
  errorFallback: string
  method: 'github.listLabels' | 'github.listAssignableUsers'
  local: (args: Parameters<typeof window.api.gh.listLabels>[0]) => Promise<T[]>
}

const ghLabelRequest: GitHubRepoMetadataRequest<GitHubLabelListItem> = {
  store: ghLabelStore,
  errorFallback: 'Failed to load labels',
  method: 'github.listLabels',
  local: (args) => window.api.gh.listLabels({ ...args, includeColors: true })
}

const ghAssigneeRequest: GitHubRepoMetadataRequest<GitHubAssignableUser> = {
  store: ghAssigneeStore,
  errorFallback: 'Failed to load assignees',
  method: 'github.listAssignableUsers',
  local: (args) => window.api.gh.listAssignableUsers(args)
}

export function useRepoLabels(
  repoPath: string | null,
  repoId?: string | null,
  options?: GitHubMetadataOptions
): RepoLabelsMetadataState {
  const result = useRepoMetadata(repoPath, repoId, options, ghLabelRequest)
  const { labels, labelColors } = useMemo(
    () => normalizeGitHubLabelList(result.data),
    [result.data]
  )
  return { ...result, data: labels, labelColors }
}

export function useRepoAssignees(
  repoPath: string | null,
  repoId?: string | null,
  options?: GitHubMetadataOptions
): MetadataListState<GitHubAssignableUser> {
  return useRepoMetadata(repoPath, repoId, options, ghAssigneeRequest)
}

function useRepoMetadata<T>(
  repoPath: string | null,
  repoId: string | null | undefined,
  options: GitHubMetadataOptions | undefined,
  request: GitHubRepoMetadataRequest<T>
): MetadataListState<T> {
  const bound = useGitHubWorkItemTarget()
  const owner = useGitHubOperationOwner({
    target: bound?.target ?? options?.target,
    repoId,
    repoPath,
    sourceContext: bound?.sourceContext
  })
  const target = owner.target
  const runtimeEnvironmentId = target.kind === 'environment' ? target.environmentId : null
  const repoSelector = runtimeEnvironmentId
    ? (getGitHubRuntimeRepoId(bound?.sourceContext, repoId) ?? repoPath ?? '')
    : (repoId ?? repoPath ?? '')
  const ownerRepo = options?.ownerRepo ?? bound?.resource.repository
  const operationScope = owner.scope
  const repositoryKey = ownerRepo
    ? `${repoSelector}::${githubRepoIdentityKey(ownerRepo)}::${bound?.sourceContext ? getTaskSourceCacheScope(bound.sourceContext) : ''}::${operationScope}`
    : `${repoSelector}::${operationScope}`
  const cacheKey =
    repoPath || repoId
      ? runtimeEnvironmentId
        ? `runtime:${runtimeEnvironmentId}:${repositoryKey}`
        : repositoryKey
      : null

  const result = useMetadataListRequest({
    cacheKey,
    store: request.store,
    errorFallback: request.errorFallback,
    load: () =>
      callGitHubTargetOperation<T[]>({
        target,
        ownerRepo,
        expectedGhAccount: owner.expectedGhAccount,
        method: request.method,
        params: {
          repo: repoSelector,
          ...(request.method === 'github.listLabels' ? { includeColors: true } : {})
        },
        timeoutMs: 15_000,
        local: (exact) =>
          request.local({
            repoPath: repoPath ?? '',
            repoId: repoId ?? undefined,
            ...(bound?.sourceContext ? { sourceContext: bound.sourceContext } : {}),
            ...exact
          })
      })
  })
  return {
    ...result,
    data: result.resolvedKey === cacheKey ? result.data : [],
    loading:
      result.loading || (cacheKey !== null && result.resolvedKey !== cacheKey && !result.error)
  }
}
