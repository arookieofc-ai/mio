import type {
  GitLabMRInvolvement,
  GitLabProjectRef,
  GitLabTodoAction,
  GitLabTodoState,
  GitLabWorkItem,
  MRListState
} from '../../../../shared/gitlab/gitlab-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { diagnoseAuth, getRateLimit } from '../../../gitlab/requests/gitlab-auth-and-rate-limit'
import {
  getWorkItemByProjectRef,
  listTodos,
  listWorkItems
} from '../../../gitlab/work-items/work-item-queries'
import {
  listAssignableUsers,
  listLabels
} from '../../../gitlab/projects/project-label-and-member-lookup'
import { listIssues } from '../../../gitlab/issues/gitlab-issue-queries'
import { listMergeRequests } from '../../../gitlab/merge-requests/merge-request-list'
import {
  normalizeGitLabIssueListArgs,
  normalizeGitLabMRListState,
  normalizeGitLabPositiveInteger,
  type GitLabIssueListState
} from '../../../gitlab/requests/gitlab-preload-args'
import { getWorkItemDetails } from '../../../gitlab/work-items/work-item-details'
import { getRepoRoutingConnectionId } from '../../../../shared/execution-host/execution-host'
import { guardWslUncPathAccess } from '../../../wsl/filesystem/wsl-unc-access-gate'

type LocalGitArgs = [] | [{ wslDistro?: string }]

export type RuntimeGitLabQueryCommandsDeps = {
  resolveRepo: (selector: string) => Promise<Repo>
  getLocalGitArgs: (repo: Repo) => LocalGitArgs
  recordProjectRecent: (projectRef: GitLabProjectRef) => void
}

export class RuntimeGitLabQueryCommands {
  constructor(private readonly deps: RuntimeGitLabQueryCommandsDeps) {}

  // Web and phones reload lists on their own; glab in WSL would boot it, so only an explicit wake may (E9).
  private readUnlessWslStopped<T>(
    repo: Repo,
    wakeWslDistro: boolean,
    read: (localGitOptions: { wslDistro?: string }) => Promise<T>
  ): Promise<T> {
    const localGitOptions = this.deps.getLocalGitArgs(repo)[0] ?? {}
    return guardWslUncPathAccess(repo.path, () => read(localGitOptions), {
      wake: wakeWslDistro,
      wslDistro: localGitOptions.wslDistro
    })
  }

  async listGitLabRepoWorkItems(
    repoSelector: string,
    state?: MRListState,
    page?: number,
    perPage?: number,
    query?: string,
    wakeWslDistro = false
  ): Promise<Awaited<ReturnType<typeof listWorkItems>>> {
    const repo = await this.deps.resolveRepo(repoSelector)
    return this.readUnlessWslStopped(repo, wakeWslDistro, (localGitOptions) =>
      listWorkItems(
        repo.path,
        state ?? 'opened',
        page ?? 1,
        perPage ?? 20,
        repo.issueSourcePreference,
        query,
        getRepoRoutingConnectionId(repo),
        localGitOptions
      )
    )
  }

  async listGitLabRepoMRs(
    repoSelector: string,
    state?: MRListState,
    page?: number,
    perPage?: number,
    query?: string,
    involvement?: GitLabMRInvolvement,
    wakeWslDistro = false
  ): Promise<Awaited<ReturnType<typeof listMergeRequests>>> {
    const repo = await this.deps.resolveRepo(repoSelector)
    return this.readUnlessWslStopped(repo, wakeWslDistro, (localGitOptions) =>
      listMergeRequests(
        repo.path,
        normalizeGitLabMRListState(state),
        normalizeGitLabPositiveInteger(page, 1, 10_000),
        normalizeGitLabPositiveInteger(perPage, 20, 100),
        repo.issueSourcePreference,
        query,
        getRepoRoutingConnectionId(repo),
        localGitOptions,
        { involvement }
      )
    )
  }

  async listGitLabRepoIssues(
    repoSelector: string,
    state?: GitLabIssueListState,
    assignee?: string,
    limit?: number,
    page?: number,
    wakeWslDistro = false
  ): Promise<{
    items: GitLabWorkItem[]
    totalPages: number
    error?: Awaited<ReturnType<typeof listIssues>>['error']
  }> {
    const repo = await this.deps.resolveRepo(repoSelector)
    const normalized = normalizeGitLabIssueListArgs({ state, assignee, limit, page })
    // Keep page after localGitOptions; spreading optional args before it shifts positions (#13538).
    const result = await this.readUnlessWslStopped(repo, wakeWslDistro, (localGitOptions) =>
      listIssues(
        repo.path,
        normalized.limit,
        repo.issueSourcePreference,
        normalized.state,
        normalized.assignee,
        getRepoRoutingConnectionId(repo),
        localGitOptions,
        normalized.page
      )
    )
    // Match TaskPage's desktop preload contract on web runtime.
    const items: GitLabWorkItem[] = result.items.map((issue) => ({
      id: `gitlab-issue-${repo.id}-${issue.number}`,
      type: 'issue' as const,
      number: issue.number,
      title: issue.title,
      state: issue.state,
      url: issue.url,
      labels: issue.labels,
      ...(issue.dueDate ? { dueDate: issue.dueDate } : {}),
      ...(issue.milestone ? { milestone: issue.milestone } : {}),
      updatedAt: issue.updatedAt ?? '',
      author: issue.author ?? null,
      repoId: repo.id
    }))
    return {
      items,
      totalPages: result.totalPages,
      ...(result.error ? { error: result.error } : {})
    }
  }

  async listGitLabRepoTodos(
    repoSelector: string,
    state?: GitLabTodoState,
    action?: GitLabTodoAction,
    wakeWslDistro = false
  ): Promise<Awaited<ReturnType<typeof listTodos>>> {
    const repo = await this.deps.resolveRepo(repoSelector)
    return this.readUnlessWslStopped(repo, wakeWslDistro, (localGitOptions) =>
      listTodos(repo.path, getRepoRoutingConnectionId(repo), localGitOptions, {
        state,
        action,
        throwOnError: true
      })
    )
  }

  diagnoseGitLabAuth(): Promise<Awaited<ReturnType<typeof diagnoseAuth>>> {
    return diagnoseAuth()
  }

  getGitLabRateLimit(options?: {
    force?: boolean
    host?: string | null
  }): Promise<Awaited<ReturnType<typeof getRateLimit>>> {
    return getRateLimit(options)
  }

  async listGitLabRepoLabels(
    repoSelector: string
  ): Promise<Awaited<ReturnType<typeof listLabels>>> {
    const repo = await this.deps.resolveRepo(repoSelector)
    return listLabels(
      repo.path,
      repo.issueSourcePreference,
      getRepoRoutingConnectionId(repo),
      ...this.deps.getLocalGitArgs(repo)
    )
  }

  async listGitLabRepoAssignableUsers(
    repoSelector: string
  ): Promise<Awaited<ReturnType<typeof listAssignableUsers>>> {
    const repo = await this.deps.resolveRepo(repoSelector)
    return listAssignableUsers(
      repo.path,
      repo.issueSourcePreference,
      getRepoRoutingConnectionId(repo),
      ...this.deps.getLocalGitArgs(repo)
    )
  }

  async getGitLabRepoWorkItemDetails(
    repoSelector: string,
    iid: number,
    type: 'issue' | 'mr',
    projectRef?: GitLabProjectRef | null,
    includeReviewDetails?: boolean,
    markViewerComments?: boolean,
    wakeWslDistro = false
  ): Promise<Awaited<ReturnType<typeof getWorkItemDetails>>> {
    const repo = await this.deps.resolveRepo(repoSelector)
    return this.readUnlessWslStopped(repo, wakeWslDistro, (localGitOptions) =>
      getWorkItemDetails(
        repo.path,
        iid,
        type,
        repo.issueSourcePreference,
        getRepoRoutingConnectionId(repo),
        projectRef,
        localGitOptions,
        { includeReviewDetails, markViewerComments }
      )
    )
  }

  async getGitLabRepoWorkItemByPath(
    repoSelector: string,
    projectRef: GitLabProjectRef,
    iid: number,
    type: 'issue' | 'mr'
  ): Promise<Awaited<ReturnType<typeof getWorkItemByProjectRef>>> {
    const repo = await this.deps.resolveRepo(repoSelector)
    const result = await getWorkItemByProjectRef(
      repo.path,
      projectRef,
      iid,
      type,
      getRepoRoutingConnectionId(repo),
      ...this.deps.getLocalGitArgs(repo)
    )
    // Successful pasted-URL lookups must update recents as desktop IPC does.
    if (result) {
      this.deps.recordProjectRecent(projectRef)
    }
    return result
  }
}
