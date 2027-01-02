import type {
  JiraIssueSummaryGenerationRequest,
  JiraIssueSummaryGenerationCancellation
} from '../../../../shared/jira/jira-issue-summary-generation'
import {
  generateJiraIssueSummaryRequest,
  cancelJiraIssueSummaryRequest,
  type JiraIssueSummaryGenerationHost
} from '../../../text-generation/requests/jira-issue-summary-requests'
import type {
  JiraIssueFilter,
  JiraIssueListFilters,
  JiraSiteSelection
} from '../../../../shared/jira/jira-types'
import { connect, disconnect, getStatus, selectSite, testConnection } from '../../../jira/client'
import { listFavouriteFilters } from '../../../jira/favourite-filters'
import { addIssueComment, createIssue, updateIssue } from '../../../jira/jira-issue-mutations'
import { getIssue, getIssueSummary } from '../../../jira/jira-issue-read'
import { getIssueComments } from '../../../jira/jira-issue-comments'
import { getProjectStatusOrder, listTransitions } from '../../../jira/jira-transition-queries'
import {
  listAssignableUsers,
  listCreateFields,
  listIssueTypes,
  listPriorities,
  searchUsers
} from '../../../jira/jira-issue-create-metadata'
import { listIssues, searchIssues } from '../../../jira/jira-issue-search'
import { listProjects } from '../../../jira/jira-project-queries'

const clampJiraLimit = (limit: number) => Math.min(Math.max(1, limit), 100)

export class RuntimeJiraCommands {
  constructor(private readonly host: JiraIssueSummaryGenerationHost) {}

  async jiraGenerateIssueSummary(
    args: JiraIssueSummaryGenerationRequest,
    owner: string,
    signal?: AbortSignal
  ) {
    return generateJiraIssueSummaryRequest(this.host, owner, args, signal)
  }

  jiraCancelGenerateIssueSummary(
    args: JiraIssueSummaryGenerationCancellation,
    owner: string
  ): { ok: true } {
    cancelJiraIssueSummaryRequest(owner, args)
    return { ok: true }
  }

  jiraConnect = connect

  async jiraDisconnect(siteId?: string): Promise<{ ok: true }> {
    await disconnect(siteId)
    return { ok: true }
  }

  jiraSelectSite = selectSite
  jiraStatus = getStatus
  jiraReadStatus = getStatus
  jiraTestConnection = testConnection

  async jiraSearchIssues(
    jql: string,
    limit = 30,
    siteId?: JiraSiteSelection,
    signal?: AbortSignal,
    strict = false
  ): ReturnType<typeof searchIssues> {
    return searchIssues(jql, clampJiraLimit(limit), siteId, signal, strict)
  }

  async jiraListIssues(
    filter?: JiraIssueFilter,
    limit = 30,
    siteId?: JiraSiteSelection,
    strict = false,
    filters?: JiraIssueListFilters
  ): ReturnType<typeof listIssues> {
    return listIssues(filter, clampJiraLimit(limit), siteId, strict, filters)
  }

  jiraCreateIssue = createIssue
  jiraGetIssue = getIssue
  jiraLookupIssueSummary = getIssueSummary
  jiraUpdateIssue = updateIssue
  jiraAddIssueComment = addIssueComment
  jiraIssueComments = getIssueComments
  jiraListProjects = listProjects
  jiraListFavouriteFilters = listFavouriteFilters
  jiraListIssueTypes = listIssueTypes
  jiraListCreateFields = listCreateFields
  jiraListPriorities = listPriorities
  jiraListAssignableUsers = listAssignableUsers
  /** Searches all users on the site, for reporter and user-picker create fields. */
  jiraSearchUsers = searchUsers
  jiraListTransitions = listTransitions
  jiraGetProjectStatusOrder = getProjectStatusOrder
}
