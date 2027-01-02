import { workspaceMethod } from '../../method-by-permission'
import { normalizeGitLabIssueListArgs } from '../../../../../gitlab/requests/gitlab-preload-args'
import { toGitLabJobLogExcerptResult } from '../../../../../../shared/source-control/checks/gitlab/gitlab-job-log-excerpt'
import {
  AddIssueComment,
  AddMRComment,
  AddMRInlineComment,
  CreateIssue,
  EmptyParams,
  GitLabRateLimit,
  IssuesList,
  JobTrace,
  MarkAllTodosAsDone,
  MarkTodoAsDone,
  MergeMr,
  MergeRequestsList,
  RepoSelector,
  ResolveMRDiscussion,
  RetryJob,
  TodosList,
  UpdateIssue,
  UpdateMr,
  UpdateMrReviewers,
  UpdateMrState,
  WorkItemByPath,
  WorkItemDetails,
  WorkItemsList
} from '../../../../../../shared/rpc-contract/source-control/gitlab-params'

export const GITLAB_METHODS = [
  workspaceMethod('gitlab.listMRs', MergeRequestsList, async (params, { runtime }) =>
    runtime.listGitLabRepoMRs(
      params.repo,
      params.state,
      params.page,
      params.perPage,
      params.query,
      params.involvement,
      params.wakeWslDistro === true
    )
  ),
  workspaceMethod('gitlab.listWorkItems', WorkItemsList, async (params, { runtime }) =>
    runtime.listGitLabRepoWorkItems(
      params.repo,
      params.state,
      params.page,
      params.perPage,
      params.query,
      params.wakeWslDistro === true
    )
  ),
  workspaceMethod('gitlab.listIssues', IssuesList, async (params, { runtime }) => {
    const normalized = normalizeGitLabIssueListArgs(params)
    return runtime.listGitLabRepoIssues(
      params.repo,
      normalized.state,
      normalized.assignee,
      normalized.limit,
      normalized.page,
      params.wakeWslDistro === true
    )
  }),
  workspaceMethod('gitlab.todos', TodosList, async (params, { runtime }) =>
    runtime.listGitLabRepoTodos(
      params.repo,
      params.state,
      params.action,
      params.wakeWslDistro === true
    )
  ),
  workspaceMethod('gitlab.markTodoAsDone', MarkTodoAsDone, async (params, { runtime }) =>
    runtime.markGitLabRepoTodoAsDone(params.repo, params.todoId)
  ),
  workspaceMethod('gitlab.markAllTodosAsDone', MarkAllTodosAsDone, async (params, { runtime }) =>
    runtime.markAllGitLabRepoTodosAsDone(params.repo)
  ),
  workspaceMethod('gitlab.diagnoseAuth', EmptyParams, async (_params, { runtime }) =>
    runtime.diagnoseGitLabAuth()
  ),
  workspaceMethod('gitlab.rateLimit', GitLabRateLimit, async (params, { runtime }) =>
    runtime.getGitLabRateLimit(params)
  ),
  workspaceMethod('gitlab.listLabels', RepoSelector, async (params, { runtime }) =>
    runtime.listGitLabRepoLabels(params.repo)
  ),
  workspaceMethod('gitlab.listAssignableUsers', RepoSelector, async (params, { runtime }) =>
    runtime.listGitLabRepoAssignableUsers(params.repo)
  ),
  workspaceMethod('gitlab.createIssue', CreateIssue, async (params, { runtime }) =>
    runtime.createGitLabRepoIssue(params.repo, params.title, params.body)
  ),
  workspaceMethod('gitlab.updateIssue', UpdateIssue, async (params, { runtime }) =>
    runtime.updateGitLabRepoIssue(params.repo, params.number, params.updates, params.projectRef)
  ),
  workspaceMethod('gitlab.addIssueComment', AddIssueComment, async (params, { runtime }) =>
    runtime.addGitLabRepoIssueComment(params.repo, params.number, params.body, params.projectRef)
  ),
  workspaceMethod('gitlab.addMRComment', AddMRComment, async (params, { runtime }) =>
    runtime.addGitLabRepoMRComment(params.repo, params.iid, params.body, params.projectRef)
  ),
  workspaceMethod('gitlab.addMRInlineComment', AddMRInlineComment, async (params, { runtime }) =>
    runtime.addGitLabRepoMRInlineComment(params.repo, params.iid, params.input, params.projectRef)
  ),
  workspaceMethod('gitlab.resolveMRDiscussion', ResolveMRDiscussion, async (params, { runtime }) =>
    runtime.resolveGitLabRepoMRDiscussion(
      params.repo,
      params.iid,
      params.discussionId,
      params.resolved,
      params.projectRef
    )
  ),
  workspaceMethod('gitlab.jobTrace', JobTrace, async (params, { runtime }) => {
    const result = await runtime.getGitLabRepoJobTrace(params.repo, params.jobId, params.projectRef)
    return params.logExcerpt ? toGitLabJobLogExcerptResult(result) : result
  }),
  workspaceMethod('gitlab.retryJob', RetryJob, async (params, { runtime }) =>
    runtime.retryGitLabRepoJob(params.repo, params.jobId, params.projectRef)
  ),
  workspaceMethod('gitlab.mergeMR', MergeMr, async (params, { runtime }) =>
    runtime.mergeGitLabRepoMR(params.repo, params.iid, params.method, params.projectRef)
  ),
  workspaceMethod('gitlab.updateMRState', UpdateMrState, async (params, { runtime }) =>
    runtime.updateGitLabRepoMRState(params.repo, params.iid, params.state, params.projectRef)
  ),
  workspaceMethod('gitlab.updateMR', UpdateMr, async (params, { runtime }) =>
    runtime.updateGitLabRepoMR(params.repo, params.iid, params.updates, params.projectRef)
  ),
  workspaceMethod('gitlab.updateMRReviewers', UpdateMrReviewers, async (params, { runtime }) =>
    runtime.updateGitLabRepoMRReviewers(
      params.repo,
      params.iid,
      params.reviewerIds,
      params.projectRef
    )
  ),
  workspaceMethod('gitlab.workItemDetails', WorkItemDetails, async (params, { runtime }) =>
    runtime.getGitLabRepoWorkItemDetails(
      params.repo,
      params.iid,
      params.type,
      params.projectRef,
      params.includeReviewDetails,
      params.markViewerComments,
      params.wakeWslDistro === true
    )
  ),
  workspaceMethod('gitlab.workItemByPath', WorkItemByPath, async (params, { runtime }) =>
    runtime.getGitLabRepoWorkItemByPath(
      params.repo,
      { host: params.host, path: params.path },
      params.iid,
      params.type
    )
  )
]
