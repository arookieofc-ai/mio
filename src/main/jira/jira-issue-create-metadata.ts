import { requireStrictJiraSite } from './jira-read-failure'
import type {
  JiraCreateField,
  JiraIssueType,
  JiraPriority,
  JiraUser
} from '../../shared/jira/jira-types'
import { readJiraList, runJiraListRequest } from './jira-list-request'
import { apiBasePath, jiraRequest } from './authenticated-request'
import { getClients } from './client'
import {
  getCreateFieldRecords,
  mapCreateField,
  mapIssueType,
  mapPriority,
  mapUser
} from './jira-issue-mapping'
import {
  asFiniteNumber,
  fetchPagedRecords,
  shouldFetchNextPage,
  type JiraPagedResponse,
  type JiraRecord
} from './jira-record-pages'

export async function listIssueTypes(
  projectIdOrKey: string,
  siteId?: string | null,
  strict = false
): Promise<JiraIssueType[]> {
  return readJiraList(siteId, strict, 'listIssueTypes', async (entry) => {
    const issueTypes = await fetchPagedRecords(entry, 'issueTypes', (startAt, maxResults) => {
      const params = new URLSearchParams({
        maxResults: String(maxResults),
        startAt: String(startAt)
      })
      // Per-project createmeta paths exist on Server/DC from Jira 8.4 onward.
      return `${apiBasePath(entry.site)}/issue/createmeta/${encodeURIComponent(
        projectIdOrKey
      )}/issuetypes?${params.toString()}`
    })
    return issueTypes.map(mapIssueType)
  })
}

export async function listCreateFields(
  projectIdOrKey: string,
  issueTypeId: string,
  siteId?: string | null,
  strict = false
): Promise<JiraCreateField[]> {
  return readJiraList(siteId, strict, 'listCreateFields', async (entry) => {
    const fields: JiraCreateField[] = []
    let startAt = 0
    const maxResults = 100
    for (let guard = 0; guard < 100; guard += 1) {
      const params = new URLSearchParams({
        maxResults: String(maxResults),
        startAt: String(startAt)
      })
      const response = await jiraRequest<JiraPagedResponse<JiraRecord>>(
        entry,
        `${apiBasePath(entry.site)}/issue/createmeta/${encodeURIComponent(
          projectIdOrKey
        )}/issuetypes/${encodeURIComponent(issueTypeId)}?${params.toString()}`
      )
      const records = getCreateFieldRecords(response)
      fields.push(
        ...records
          .map((record) => mapCreateField(record))
          .filter((field): field is JiraCreateField => field !== null)
      )
      if (!shouldFetchNextPage(response, startAt, records, maxResults)) {
        break
      }
      startAt += asFiniteNumber(response.maxResults) ?? maxResults
    }
    return fields
  })
}

export async function listPriorities(
  siteId?: string | null,
  strict = false
): Promise<JiraPriority[]> {
  return readJiraList(siteId, strict, 'listPriorities', async (entry) => {
    const response = await jiraRequest<JiraRecord[]>(entry, `${apiBasePath(entry.site)}/priority`)
    return response.map(mapPriority).filter((priority): priority is JiraPriority => !!priority)
  })
}

async function searchSiteUsers(
  scope: { issueKey: string } | undefined,
  query: string | undefined,
  siteId: string | null | undefined,
  strict: boolean
): Promise<JiraUser[]> {
  const entries = await getClients(siteId)
  requireStrictJiraSite(entries, siteId, strict)
  const entry = entries[0]
  if (!entry) {
    return []
  }
  const isServer = entry.site.authType === 'server'
  const params = new URLSearchParams({ ...scope, maxResults: '50' })
  const filter = query?.trim()
  // Server/DC requires a nonempty username for general search; assignable search can omit it.
  if (filter || !scope) {
    params.set(isServer ? 'username' : 'query', filter || (isServer ? '.' : ''))
  }
  const path = scope ? 'user/assignable/search' : 'user/search'
  const label = scope ? 'listAssignableUsers' : 'searchUsers'
  return runJiraListRequest(entry, strict, label, async () => {
    const response = await jiraRequest<JiraRecord[]>(
      entry,
      `${apiBasePath(entry.site)}/${path}?${params.toString()}`
    )
    return response.map(mapUser).filter((user): user is JiraUser => !!user)
  })
}

/** Create user-pickers need all users, not just assignable users; return [] if browse-users is denied. */
export async function searchUsers(query?: string, siteId?: string | null): Promise<JiraUser[]> {
  return searchSiteUsers(undefined, query, siteId, false)
}

export async function listAssignableUsers(
  key: string,
  query?: string,
  siteId?: string | null,
  strict = false
): Promise<JiraUser[]> {
  return searchSiteUsers({ issueKey: key }, query, siteId, strict)
}
