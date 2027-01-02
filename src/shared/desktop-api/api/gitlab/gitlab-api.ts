import type { Merged } from '../../desktop-contracts'
import type { TaskSourceContext } from '../../../work-items/task-source-context'
import type { ClassifiedError } from '../../../errors/classified-error'
import type {
  GetGitLabRateLimitResult,
  GitLabAssignableUser,
  GitLabAuthDiagnostic,
  GitLabCommentResult,
  GitLabDiscussionResolveResult,
  GitLabIssueInfo,
  GitLabIssueUpdate,
  GitLabJobTraceResult,
  GitLabMergeMRResult,
  GitLabMRInlineCommentInput,
  GitLabMRReviewersUpdateResult,
  GitLabMRUpdate,
  GitLabMRInvolvement,
  GitLabProjectRef,
  GitLabRetryJobResult,
  GitLabTodo,
  GitLabTodoAction,
  GitLabTodoMutationResult,
  GitLabTodoState,
  GitLabViewer,
  GitLabWorkItem,
  GitLabWorkItemDetails,
  ListMergeRequestsResult,
  MRInfo,
  MRListState
} from '../../../gitlab/gitlab-types'

export type GitLabRepoSelectorArgs = {
  repoPath: string
  repoId?: string | null
  sourceContext?: TaskSourceContext | null
  /** Desktop IPC-only owner guard; web adapters remove it before runtime RPC. */
  repoOwnerExecutionHostId?: string
}

type RepoArgs<Fields> = GitLabRepoSelectorArgs & Merged<Fields>

type WorkItemListOptions = {
  wakeWslDistro?: boolean
  state?: MRListState
  page?: number
  perPage?: number
  query?: string
}

type MergeRequestTarget = {
  iid: number
  projectRef?: GitLabProjectRef | null
}

type JobTarget = {
  jobId: number
  projectRef?: GitLabProjectRef | null
}

type MutationResult = { ok: true } | { ok: false; error: string }

export type GitLabApi = {
  viewer: () => Promise<GitLabViewer | null>
  diagnoseAuth: () => Promise<GitLabAuthDiagnostic>
  rateLimit: (args?: { force?: boolean; host?: string | null }) => Promise<GetGitLabRateLimitResult>
  projectSlug: (args: GitLabRepoSelectorArgs) => Promise<GitLabProjectRef | null>
  mrForBranch: (
    args: RepoArgs<{
      branch: string
      linkedMRIid?: number | null
    }>
  ) => Promise<MRInfo | null>
  mr: (args: RepoArgs<{ iid: number }>) => Promise<MRInfo | null>
  listMRs: (
    args: RepoArgs<WorkItemListOptions & { involvement?: GitLabMRInvolvement }>
  ) => Promise<ListMergeRequestsResult>
  /** The merged filter excludes issues. */
  listWorkItems: (args: RepoArgs<WorkItemListOptions>) => Promise<ListMergeRequestsResult>
  issue: (args: RepoArgs<{ number: number }>) => Promise<GitLabIssueInfo | null>
  listIssues: (
    args: RepoArgs<{
      wakeWslDistro?: boolean
      state?: 'opened' | 'closed' | 'all'
      assignee?: string
      limit?: number
      page?: number
    }>
  ) => Promise<{
    items: GitLabWorkItem[]
    /** Optional while paired with a host older than issue pagination. */
    totalPages?: number
    error?: ClassifiedError
  }>
  createIssue: (
    args: RepoArgs<{
      title: string
      body: string
    }>
  ) => Promise<{ ok: true; number: number; url: string } | { ok: false; error: string }>
  updateIssue: (
    args: RepoArgs<{
      number: number
      updates: GitLabIssueUpdate
    }>
  ) => Promise<MutationResult>
  addIssueComment: (
    args: RepoArgs<{
      number: number
      body: string
    }>
  ) => Promise<GitLabCommentResult>
  listLabels: (args: GitLabRepoSelectorArgs) => Promise<string[]>
  listAssignableUsers: (args: GitLabRepoSelectorArgs) => Promise<GitLabAssignableUser[]>
  /** Cross-project user-scoped todos (gitlab.com/dashboard/todos). */
  todos: (
    args: RepoArgs<{
      wakeWslDistro?: boolean
      state?: GitLabTodoState
      action?: GitLabTodoAction
      background?: boolean
    }>
  ) => Promise<GitLabTodo[]>
  markTodoAsDone: (args: RepoArgs<{ todoId: number }>) => Promise<GitLabTodoMutationResult>
  markAllTodosAsDone: (args: GitLabRepoSelectorArgs) => Promise<GitLabTodoMutationResult>
  workItemDetails: (
    args: RepoArgs<{
      iid: number
      type: 'issue' | 'mr'
      includeReviewDetails?: boolean
      /** A checks-panel poll: refused rather than booting a stopped WSL distro. */
      background?: boolean
    }>
  ) => Promise<GitLabWorkItemDetails | null>
  closeMR: (args: RepoArgs<MergeRequestTarget>) => Promise<MutationResult>
  reopenMR: (args: RepoArgs<MergeRequestTarget>) => Promise<MutationResult>
  mergeMR: (
    args: RepoArgs<MergeRequestTarget & { method?: 'merge' | 'squash' | 'rebase' }>
  ) => Promise<GitLabMergeMRResult>
  updateMR: (
    args: RepoArgs<MergeRequestTarget & { updates: GitLabMRUpdate }>
  ) => Promise<MutationResult>
  updateMRReviewers: (
    args: RepoArgs<MergeRequestTarget & { reviewerIds: number[] }>
  ) => Promise<GitLabMRReviewersUpdateResult>
  addMRComment: (
    args: RepoArgs<{
      iid: number
      body: string
    }>
  ) => Promise<GitLabCommentResult>
  addMRInlineComment: (
    args: RepoArgs<MergeRequestTarget & { input: GitLabMRInlineCommentInput }>
  ) => Promise<GitLabCommentResult>
  resolveMRDiscussion: (
    args: RepoArgs<{
      iid: number
      discussionId: string
      resolved: boolean
    }>
  ) => Promise<GitLabDiscussionResolveResult>
  jobTrace: (args: RepoArgs<JobTarget & { logExcerpt?: boolean }>) => Promise<GitLabJobTraceResult>
  retryJob: (args: RepoArgs<JobTarget>) => Promise<GitLabRetryJobResult>
  workItemByPath: (
    args: RepoArgs<{
      host: string
      path: string
      iid: number
      type: 'issue' | 'mr'
    }>
  ) => Promise<Omit<GitLabWorkItem, 'repoId'> | null>
}
