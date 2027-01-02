import { accountsAdminMethod, workspaceMethod } from '../../method-by-permission'
import { assertIntegrationCredentialCaller } from '../../../callers/integration-credential-caller'
import { LINEAR_PROJECT_CREATE_METHOD } from './linear-project-create'
import { LINEAR_ISSUE_LIST_METHOD, LINEAR_MCP_ISSUE_LIST_METHOD } from './linear-issue-list-method'
import {
  Connect,
  CreateIssue,
  CustomViewContents,
  CustomViewId,
  IssueComment,
  IssueId,
  IssueUpdate,
  LinearIssueCommentsParams,
  ListCustomViews,
  ListProjects,
  ProjectId,
  ProjectIssues,
  SearchIssues,
  SelectWorkspace,
  TeamId,
  WorkspaceSelection
} from '../../../../../../shared/rpc-contract/linear/linear-params'

const LINEAR_ACCESS_CHANGE_REFUSAL =
  'An agent cannot change this server’s Linear access over a pairing. Change it in Settings on the server or use its local Mio CLI.'

export const LINEAR_METHODS = [
  accountsAdminMethod('linear.connect', Connect, async (params, context) => {
    assertIntegrationCredentialCaller(context, LINEAR_ACCESS_CHANGE_REFUSAL)
    return context.runtime.linearConnect(params.apiKey.trim())
  }),
  accountsAdminMethod('linear.disconnect', WorkspaceSelection, async (params, context) => {
    assertIntegrationCredentialCaller(context, LINEAR_ACCESS_CHANGE_REFUSAL)
    return context.runtime.linearDisconnect(params?.workspaceId)
  }),
  accountsAdminMethod('linear.selectWorkspace', SelectWorkspace, async (params, context) => {
    assertIntegrationCredentialCaller(context, LINEAR_ACCESS_CHANGE_REFUSAL)
    return context.runtime.linearSelectWorkspace(params.workspaceId.trim())
  }),
  workspaceMethod('linear.status', null, async (_params, { runtime }) => runtime.linearStatus()),
  workspaceMethod('linear.testConnection', WorkspaceSelection, async (params, context) => {
    assertIntegrationCredentialCaller(context, LINEAR_ACCESS_CHANGE_REFUSAL)
    return context.runtime.linearTestConnection(params?.workspaceId)
  }),
  workspaceMethod('linear.searchIssues', SearchIssues, async (params, { runtime }) =>
    runtime.linearSearchIssues(params.query, params.limit, params.workspaceId)
  ),
  LINEAR_ISSUE_LIST_METHOD,
  LINEAR_MCP_ISSUE_LIST_METHOD,
  workspaceMethod('linear.createIssue', CreateIssue, async (params, { runtime }) =>
    runtime.linearCreateIssue(
      params.teamId.trim(),
      params.title.trim(),
      params.description?.trim() || undefined,
      params.workspaceId,
      params.parentIssueId,
      params.projectId,
      {
        stateId: params.stateId,
        priority: params.priority,
        assigneeId: params.assigneeId,
        labelIds: params.labelIds
      }
    )
  ),
  workspaceMethod('linear.getIssue', IssueId, async (params, { runtime }) =>
    runtime.linearGetIssue(params.id.trim(), params.workspaceId)
  ),
  workspaceMethod('linear.updateIssue', IssueUpdate, async (params, { runtime }) =>
    runtime.linearUpdateIssue(params.id.trim(), params.updates, params.workspaceId)
  ),
  workspaceMethod('linear.addIssueComment', IssueComment, async (params, { runtime }) =>
    runtime.linearAddIssueComment(params.issueId.trim(), params.body.trim(), params.workspaceId)
  ),
  workspaceMethod('linear.issueComments', LinearIssueCommentsParams, async (params, { runtime }) =>
    runtime.linearIssueComments(params.issueId.trim(), params.workspaceId)
  ),
  workspaceMethod('linear.listTeams', WorkspaceSelection, async (params, { runtime }) =>
    runtime.linearListTeams(params?.workspaceId)
  ),
  workspaceMethod('linear.listProjects', ListProjects, async (params, { runtime }) =>
    runtime.linearListProjects(params?.query, params?.limit, params?.workspaceId, params?.force)
  ),
  LINEAR_PROJECT_CREATE_METHOD,
  workspaceMethod('linear.getProject', ProjectId, async (params, { runtime }) =>
    runtime.linearGetProject(params.id.trim(), params.workspaceId.trim(), params.force)
  ),
  workspaceMethod('linear.listProjectIssues', ProjectIssues, async (params, { runtime }) =>
    runtime.linearListProjectIssues(
      params.projectId.trim(),
      params.limit,
      params.workspaceId.trim(),
      params.force
    )
  ),
  workspaceMethod('linear.listCustomViews', ListCustomViews, async (params, { runtime }) =>
    runtime.linearListCustomViews(params.model, params.limit, params.workspaceId, params.force)
  ),
  workspaceMethod('linear.getCustomView', CustomViewId, async (params, { runtime }) =>
    runtime.linearGetCustomView(
      params.viewId.trim(),
      params.model,
      params.workspaceId.trim(),
      params.force
    )
  ),
  workspaceMethod('linear.listCustomViewIssues', CustomViewContents, async (params, { runtime }) =>
    runtime.linearListCustomViewIssues(
      params.viewId.trim(),
      params.limit,
      params.workspaceId.trim(),
      params.force
    )
  ),
  workspaceMethod(
    'linear.listCustomViewProjects',
    CustomViewContents,
    async (params, { runtime }) =>
      runtime.linearListCustomViewProjects(
        params.viewId.trim(),
        params.limit,
        params.workspaceId.trim(),
        params.force
      )
  ),
  workspaceMethod('linear.teamStates', TeamId, async (params, { runtime }) =>
    runtime.linearTeamStates(params.teamId.trim(), params.workspaceId)
  ),
  workspaceMethod('linear.teamLabels', TeamId, async (params, { runtime }) =>
    runtime.linearTeamLabels(params.teamId.trim(), params.workspaceId)
  ),
  workspaceMethod('linear.teamMembers', TeamId, async (params, { runtime }) =>
    runtime.linearTeamMembers(params.teamId.trim(), params.workspaceId)
  )
]
