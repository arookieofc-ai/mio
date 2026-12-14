import type { ClassifiedError } from '../../../shared/errors/classified-error'
import type { GitLabCommentResult, GitLabIssueInfo } from '../../../shared/gitlab/gitlab-types'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import { mapGitLabIssueInfo } from '../requests/gitlab-response-mapping'
import { mapCreatedGitLabNote, type CreatedGitLabNote } from '../requests/gitlab-created-note'
// prettier-ignore
import { glabApiWithHeaders, withGlabRequestSlot } from '../requests/glab-request-admission'
import { glabExecFileAsync } from '../../git/command-runner/hosted-cli/glab-exec-file'
import { getIssueProjectRef, resolveIssueSource } from './gitlab-issue-source-resolution'
import { classifyListFetchError, glabMutationFailure } from '../requests/glab-error-classification'
import { getGlabKnownHosts, type LocalGitExecOptions } from '../projects/gitlab-known-host-probe'
import { glabRepoExecOptions, glabHostnameArgs } from '../projects/gitlab-project-ref-resolution'
import { parseGlabJsonList, parseGlabPagination } from '../requests/glab-api-response'
import type { ProjectRef } from '../projects/project-ref-parser'
import { encodedProject } from '../projects/project-path-encoding'
import { isTaskRepositoryIneligible } from '../../git/remotes/task-repository-eligibility'
import { codeHostFailure } from '../../../shared/source-control/code-host-failure-copy'

// Distinguish a confirmed empty list from fetch failure.
export type IssueListResult = {
  items: GitLabIssueInfo[]
  /** 0 when the listing failed — the caller keeps its current pager instead of collapsing it. */
  totalPages: number
  error?: ClassifiedError
}

/** Keep heuristic source resolution for durable issue-number links when live list preferences change. */
export async function getIssue(
  repoPath: string,
  issueNumber: number,
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabIssueInfo | null> {
  const knownHosts = await getGlabKnownHosts(connectionId, localGitOptions)
  const projectRef = await getIssueProjectRef(repoPath, knownHosts, connectionId, localGitOptions)
  // Unresolved SSH projects have no usable local cwd; do not attempt glab repository inference.
  if (!projectRef) {
    return null
  }
  return withGlabRequestSlot(
    async () => {
      const { stdout } = await glabExecFileAsync(
        [
          'api',
          ...glabHostnameArgs(projectRef, connectionId),
          `projects/${encodedProject(projectRef.path)}/issues/${issueNumber}`
        ],
        glabRepoExecOptions(repoPath, connectionId, localGitOptions)
      )
      const data = JSON.parse(stdout)
      return mapGitLabIssueInfo(data)
    },
    () => null
  )
}

// GitLab issues have no merged state; all omits the API state parameter.
export type IssueListState = 'opened' | 'closed' | 'all'

export async function listIssues(
  repoPath: string,
  limit = 20,
  preference?: IssueSourcePreference,
  state: IssueListState = 'opened',
  assignee?: string,
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {},
  page = 1
): Promise<IssueListResult> {
  const currentPage = Number.isFinite(page) ? Math.max(1, Math.trunc(page)) : 1
  const perPage = Number.isFinite(limit) ? Math.max(1, Math.trunc(limit)) : 20
  const knownHosts = await getGlabKnownHosts(connectionId, localGitOptions)
  const { source: projectRef } = await resolveIssueSource(
    repoPath,
    preference,
    knownHosts,
    connectionId,
    localGitOptions
  )
  // Isolate unresolved projects instead of letting cwd inference fail the cross-project aggregate.
  if (!projectRef) {
    if (await isTaskRepositoryIneligible(repoPath, 'gitlab', connectionId, localGitOptions)) {
      return { items: [], totalPages: 0 }
    }
    return {
      items: [],
      totalPages: 0,
      error: {
        type: 'not_found',
        message: 'Could not resolve a GitLab project for this repository.'
      }
    }
  }
  return withGlabRequestSlot(
    async () => {
      const stateParam = state === 'all' ? '' : `&state=${state}`
      const scopeParam = assignee === '@me' ? '&scope=assigned_to_me' : ''
      const { body, headers } = await glabApiWithHeaders(
        [
          ...glabHostnameArgs(projectRef, connectionId),
          `projects/${encodedProject(projectRef.path)}/issues?page=${currentPage}&per_page=${perPage}&order_by=updated_at&sort=desc${stateParam}${scopeParam}`
        ],
        glabRepoExecOptions(repoPath, connectionId, localGitOptions)
      )
      const data = parseGlabJsonList<Record<string, unknown>>(body)
      const { totalPages } = parseGlabPagination(headers, currentPage, perPage, data.length)
      return {
        items: data.map((d) => mapGitLabIssueInfo(d as Parameters<typeof mapGitLabIssueInfo>[0])),
        totalPages
      }
    },
    (err) => ({
      items: [],
      totalPages: 0,
      error: classifyListFetchError(err)
    })
  )
}

/** Explicit project paths retain the selected source independently of cwd remotes. */
export async function createIssue(
  repoPath: string,
  title: string,
  body: string,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<{ ok: true; number: number; url: string } | { ok: false; error: string }> {
  const trimmedTitle = title.trim()
  if (!trimmedTitle) {
    return codeHostFailure('titleRequired')
  }
  const knownHosts = await getGlabKnownHosts(connectionId, localGitOptions)
  const { source: projectRef } = await resolveIssueSource(
    repoPath,
    preference,
    knownHosts,
    connectionId,
    localGitOptions
  )
  if (!projectRef) {
    return codeHostFailure('gitlab.projectUnresolved')
  }
  return withGlabRequestSlot(
    async () => {
      const { stdout } = await glabExecFileAsync(
        [
          'api',
          ...glabHostnameArgs(projectRef, connectionId),
          '-X',
          'POST',
          `projects/${encodedProject(projectRef.path)}/issues`,
          '-f',
          `title=${trimmedTitle}`,
          '-f',
          `description=${body}`
        ],
        glabRepoExecOptions(repoPath, connectionId, localGitOptions)
      )
      const data = JSON.parse(stdout) as { iid?: number; web_url?: string; url?: string }
      if (typeof data.iid !== 'number') {
        return codeHostFailure('gitlab.unexpectedResponse')
      }
      return {
        ok: true,
        number: data.iid,
        url: String(data.web_url ?? data.url ?? '')
      }
    },
    (err) => {
      const message = err instanceof Error ? err.message : String(err)
      return { ok: false, error: message }
    }
  )
}

export async function addIssueComment(
  repoPath: string,
  issueNumber: number,
  body: string,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  projectRefOverride?: ProjectRef | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabCommentResult> {
  const projectRef =
    projectRefOverride ??
    (
      await resolveIssueSource(
        repoPath,
        preference,
        await getGlabKnownHosts(connectionId, localGitOptions),
        connectionId,
        localGitOptions
      )
    ).source
  if (!projectRef) {
    return codeHostFailure('gitlab.projectUnresolved')
  }
  return withGlabRequestSlot(async () => {
    const { stdout } = await glabExecFileAsync(
      [
        'api',
        ...glabHostnameArgs(projectRef, connectionId),
        '-X',
        'POST',
        `projects/${encodedProject(projectRef.path)}/issues/${issueNumber}/notes`,
        '-f',
        `body=${body}`
      ],
      glabRepoExecOptions(repoPath, connectionId, localGitOptions)
    )
    const note: CreatedGitLabNote = JSON.parse(stdout)
    return { ok: true, comment: mapCreatedGitLabNote(note, body) }
  }, glabMutationFailure)
}
