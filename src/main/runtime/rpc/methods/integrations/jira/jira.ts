import {
  JIRA_PAYLOAD_CHUNK_CHARS,
  JIRA_PAYLOAD_MAX_CHARS
} from '../../../../../../shared/jira/jira-payload-stream'
import { accountsAdminMethod, workspaceMethod } from '../../method-by-permission'
import { defineStreamingMethod, type RpcContext } from '../../../core'
import { assertIntegrationCredentialCaller } from '../../../callers/integration-credential-caller'
import { JIRA_ATTACHMENT_IMAGE_METHODS } from './jira-attachment-image'
import { JiraFavouriteFilterParams } from '../../../../../../shared/rpc-contract/jira/jira-favourite-filter-params'
import {
  AssignableUsers,
  GenerateIssueSummary,
  CancelGenerateIssueSummary,
  Connect,
  CreateIssue,
  IssueComment,
  IssueKey,
  IssueUpdate,
  ListIssues,
  ProjectIssueTypeFields,
  ProjectIssueTypes,
  ProjectStatusOrder,
  SearchIssues,
  SelectSite,
  SiteSelection,
  UserSearch
} from '../../../../../../shared/rpc-contract/jira/jira-params'

/** Emits a Jira result over RPC, normalizing it to the shape clients decode. */
function emitJiraPayload(value: unknown, emit: (result: unknown) => void): void {
  const payload = JSON.stringify(value)
  if (payload.length > JIRA_PAYLOAD_MAX_CHARS) {
    throw new Error('Jira payload exceeded the transfer limit.')
  }
  // Chunk inline images under the remote WebSocket's 1 MiB frame cap, including SSH.
  for (let offset = 0; offset < payload.length; offset += JIRA_PAYLOAD_CHUNK_CHARS) {
    emit({ type: 'chunk', content: payload.slice(offset, offset + JIRA_PAYLOAD_CHUNK_CHARS) })
  }
  emit({ type: 'end' })
}

function generationOwner(context: Pick<RpcContext, 'pairedDeviceId' | 'caller'>): string {
  // One-shot RPCs use different sockets for Generate and Stop.
  if (context.pairedDeviceId) {
    return `device:${context.pairedDeviceId}`
  }
  if (context.caller?.kind === 'paired-device') {
    return `device:${context.caller.deviceId}`
  }
  if (context.caller?.kind === 'local-cli') {
    return 'local-cli'
  }
  if (context.caller?.kind === 'desktop') {
    return 'desktop'
  }
  throw new Error('A title generation request needs an authenticated connection.')
}

const JIRA_ACCESS_CHANGE_REFUSAL =
  'An agent cannot change this server’s Jira access over a pairing. Change Jira access in Settings > Integrations.'

export const JIRA_METHODS = [
  ...JIRA_ATTACHMENT_IMAGE_METHODS,
  workspaceMethod('jira.generateIssueSummary', GenerateIssueSummary, (params, context) =>
    context.runtime.jiraGenerateIssueSummary(params, generationOwner(context), context.signal)
  ),
  workspaceMethod(
    'jira.cancelGenerateIssueSummary',
    CancelGenerateIssueSummary,
    (params, context) =>
      context.runtime.jiraCancelGenerateIssueSummary(params, generationOwner(context))
  ),
  accountsAdminMethod('jira.connect', Connect, async (params, context) => {
    assertIntegrationCredentialCaller(context, JIRA_ACCESS_CHANGE_REFUSAL)
    return context.runtime.jiraConnect({
      siteUrl: params.siteUrl.trim(),
      email: params.email?.trim() ?? '',
      apiToken: params.apiToken.trim(),
      authType: params.authType
    })
  }),
  accountsAdminMethod('jira.disconnect', SiteSelection, async (params, context) => {
    assertIntegrationCredentialCaller(context, JIRA_ACCESS_CHANGE_REFUSAL)
    return context.runtime.jiraDisconnect(params?.siteId)
  }),
  accountsAdminMethod('jira.selectSite', SelectSite, async (params, context) => {
    assertIntegrationCredentialCaller(context, JIRA_ACCESS_CHANGE_REFUSAL)
    return context.runtime.jiraSelectSite(params.siteId.trim())
  }),
  workspaceMethod('jira.status', null, async (_params, { runtime }) => runtime.jiraStatus()),
  workspaceMethod('jira.readStatus', null, async (_params, { runtime }) =>
    runtime.jiraReadStatus()
  ),
  workspaceMethod('jira.testConnection', SiteSelection, async (params, { runtime }) =>
    runtime.jiraTestConnection(params?.siteId)
  ),
  workspaceMethod('jira.searchIssues', SearchIssues, async (params, { runtime, signal }) =>
    runtime.jiraSearchIssues(params.jql, params.limit, params.siteId, signal, params.strict)
  ),
  workspaceMethod('jira.listIssues', ListIssues, async (params, { runtime }) =>
    runtime.jiraListIssues(
      params?.filter,
      params?.limit,
      params?.siteId,
      params?.strict,
      params?.filters
    )
  ),
  workspaceMethod('jira.getIssue', IssueKey, async (params, { runtime }) =>
    runtime.jiraGetIssue(params.key.trim(), params.siteId, params.strict, params.mediaFormat)
  ),
  workspaceMethod('jira.lookupIssueSummary', IssueKey, async (params, { runtime, signal }) => {
    if (!params.siteId) {
      throw new Error('Site ID is required')
    }
    return runtime.jiraLookupIssueSummary(params.key.trim(), params.siteId, signal)
  }),
  defineStreamingMethod({
    name: 'jira.getIssueStream',
    permission: 'workspace',
    params: IssueKey,
    handler: async (params, { runtime }, emit) => {
      emitJiraPayload(
        await runtime.jiraGetIssue(
          params.key.trim(),
          params.siteId,
          params.strict,
          params.mediaFormat
        ),
        emit
      )
    }
  }),
  workspaceMethod('jira.createIssue', CreateIssue, async (params, { runtime }) =>
    runtime.jiraCreateIssue({
      siteId: params.siteId,
      projectId: params.projectId.trim(),
      issueTypeId: params.issueTypeId.trim(),
      title: params.title.trim(),
      description: params.description?.trim() || undefined,
      customFields: params.customFields,
      userFieldKeys: params.userFieldKeys
    })
  ),
  workspaceMethod('jira.updateIssue', IssueUpdate, async (params, { runtime }) =>
    runtime.jiraUpdateIssue(params.key.trim(), params.updates, params.siteId)
  ),
  workspaceMethod('jira.addIssueComment', IssueComment, async (params, { runtime }) =>
    runtime.jiraAddIssueComment(params.key.trim(), params.body.trim(), params.siteId)
  ),
  workspaceMethod('jira.issueComments', IssueKey, async (params, { runtime }) =>
    runtime.jiraIssueComments(params.key.trim(), params.siteId, params.strict, params.mediaFormat)
  ),
  defineStreamingMethod({
    name: 'jira.issueCommentsStream',
    permission: 'workspace',
    params: IssueKey,
    handler: async (params, { runtime }, emit) => {
      emitJiraPayload(
        await runtime.jiraIssueComments(
          params.key.trim(),
          params.siteId,
          params.strict,
          params.mediaFormat
        ),
        emit
      )
    }
  }),
  workspaceMethod(
    'jira.listFavouriteFilters',
    JiraFavouriteFilterParams,
    async (params, { runtime, signal }) => runtime.jiraListFavouriteFilters(params.siteId, signal)
  ),
  workspaceMethod('jira.listProjects', SiteSelection, async (params, { runtime }) =>
    runtime.jiraListProjects(params?.siteId, params?.strict)
  ),
  workspaceMethod('jira.listIssueTypes', ProjectIssueTypes, async (params, { runtime }) =>
    runtime.jiraListIssueTypes(params.projectIdOrKey.trim(), params.siteId, params.strict)
  ),
  workspaceMethod('jira.listCreateFields', ProjectIssueTypeFields, async (params, { runtime }) =>
    runtime.jiraListCreateFields(
      params.projectIdOrKey.trim(),
      params.issueTypeId.trim(),
      params.siteId,
      params.strict
    )
  ),
  workspaceMethod('jira.listPriorities', SiteSelection, async (params, { runtime }) =>
    runtime.jiraListPriorities(params?.siteId, params?.strict)
  ),
  workspaceMethod('jira.listAssignableUsers', AssignableUsers, async (params, { runtime }) =>
    runtime.jiraListAssignableUsers(params.key.trim(), params.query, params.siteId, params.strict)
  ),
  workspaceMethod('jira.searchUsers', UserSearch, async (params, { runtime }) =>
    runtime.jiraSearchUsers(params.query, params.siteId)
  ),
  workspaceMethod('jira.listTransitions', IssueKey, async (params, { runtime }) =>
    runtime.jiraListTransitions(params.key.trim(), params.siteId, params.strict)
  ),
  workspaceMethod('jira.getProjectStatusOrder', ProjectStatusOrder, async (params, { runtime }) =>
    runtime.jiraGetProjectStatusOrder(params.projectKey.trim(), params.siteId)
  )
]
