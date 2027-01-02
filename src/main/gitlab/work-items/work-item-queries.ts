import { gitLabProjectReader } from '../projects/gitlab-project-resource'
import type { ClassifiedError } from '../../../shared/errors/classified-error'
import type {
  GitLabPagedResult,
  GitLabTodo,
  GitLabTodoAction,
  GitLabTodoState,
  GitLabWorkItem,
  MRListState
} from '../../../shared/gitlab/gitlab-types'
import {
  normalizeGitLabTodoAction,
  normalizeGitLabTodoState
} from '../requests/gitlab-preload-args'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import { mapIssueToWorkItem, mapMRToWorkItem } from '../requests/gitlab-response-mapping'
import { withGlabRequestSlot } from '../requests/glab-request-admission'
import { classifyListFetchError } from '../requests/glab-error-classification'
import { getGlabKnownHosts, type LocalGitExecOptions } from '../projects/gitlab-known-host-probe'
import {
  getProjectRef,
  glabHostnameArgs,
  glabRepoExecOptions
} from '../projects/gitlab-project-ref-resolution'
import { glabExecFileAsync } from '../../git/command-runner/hosted-cli/glab-exec-file'
import { parseGlabJsonList } from '../requests/glab-api-response'
import { resolvePreferredProject } from '../issues/gitlab-issue-source-resolution'
import type { ProjectRef } from '../projects/project-ref-parser'
import { encodedProject } from '../projects/project-path-encoding'
import type { IssueListState } from '../issues/gitlab-issue-queries'
import { listMergeRequests } from '../merge-requests/merge-request-list'

export async function getWorkItemByProjectRef(
  repoPath: string,
  projectRef: ProjectRef,
  iid: number,
  type: 'issue' | 'mr',
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabWorkItem | null> {
  return withGlabRequestSlot(
    async () => {
      const resource = type === 'mr' ? 'merge_requests' : 'issues'
      const { stdout } = await glabExecFileAsync(
        [
          'api',
          // Pasted hosts are authoritative; cwd remotes must not redirect them.
          ...(projectRef.host ? ['--hostname', projectRef.host] : []),
          `projects/${encodedProject(projectRef.path)}/${resource}/${iid}`
        ],
        glabRepoExecOptions(repoPath, connectionId, localGitOptions)
      )
      const data = JSON.parse(stdout)
      if (type === 'mr') {
        return mapMRToWorkItem(data, projectRef.path, projectRef)
      }
      return mapIssueToWorkItem(data, projectRef.path, projectRef)
    },
    () => null
  )
}

function mrStateToIssueState(state: MRListState): IssueListState | null {
  // Issues have no merged state; null omits the issue half entirely.
  switch (state) {
    case 'opened':
      return 'opened'
    case 'closed':
      return 'closed'
    case 'all':
      return 'all'
    case 'merged':
      return null
  }
}

export async function listWorkItems(
  repoPath: string,
  state: MRListState = 'opened',
  page = 1,
  perPage = 20,
  preference?: IssueSourcePreference,
  query?: string,
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<GitLabPagedResult<GitLabWorkItem>> {
  const issueState = mrStateToIssueState(state)
  const projectRef = await resolvePreferredProject(
    repoPath,
    preference,
    connectionId,
    localGitOptions
  )
  if (!projectRef) {
    return {
      items: [],
      page,
      perPage,
      totalCount: 0,
      totalPages: 0,
      error: {
        type: 'not_found',
        message: 'No GitLab project found for this repository.'
      }
    }
  }
  // Read raw issue API data to preserve updated_at for the combined sort; fetch both halves concurrently.
  const [mrs, issues] = await Promise.all([
    listMergeRequests(
      repoPath,
      state,
      page,
      perPage,
      preference,
      query,
      connectionId,
      localGitOptions
    ),
    issueState === null
      ? Promise.resolve({
          items: [] as GitLabWorkItem[],
          error: undefined as ClassifiedError | undefined
        })
      : fetchIssuesAsWorkItems(
          repoPath,
          projectRef,
          issueState,
          page,
          perPage,
          query,
          connectionId,
          localGitOptions
        )
  ])
  const merged = [...mrs.items, ...issues.items].sort((a, b) =>
    (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
  )
  // Prefer MR failures because projects can legitimately disable issues.
  const error: ClassifiedError | undefined = mrs.error ?? issues.error
  return {
    items: merged,
    page,
    perPage,
    // Cross-type totals are approximate because GitLab cannot paginate MR/issue unions.
    totalCount: mrs.totalCount,
    totalPages: mrs.totalPages,
    ...(error ? { error } : {})
  }
}

function issueSearchParam(query?: string): string {
  const trimmed = query?.trim()
  if (!trimmed) {
    return ''
  }
  // GitLab text search does not interpret issue-reference syntax; use the IID filter for #N.
  const iid = /^#(\d+)$/.exec(trimmed)?.[1]
  return iid ? `&iids[]=${iid}` : `&search=${encodeURIComponent(trimmed)}`
}

export async function fetchIssuesAsWorkItems(
  repoPath: string,
  projectRef: ProjectRef,
  state: IssueListState,
  page: number,
  perPage: number,
  query?: string,
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<{ items: GitLabWorkItem[]; error: ClassifiedError | undefined }> {
  return withGlabRequestSlot(
    async () => {
      const stateParam = state === 'all' ? '' : `&state=${state}`
      const searchParam = issueSearchParam(query)
      const read = gitLabProjectReader(repoPath, projectRef, connectionId, localGitOptions)
      const { stdout } = await read(
        `/issues?page=${page}&per_page=${perPage}&order_by=updated_at&sort=desc${stateParam}${searchParam}`
      )
      const data = parseGlabJsonList<Parameters<typeof mapIssueToWorkItem>[0]>(stdout)
      return {
        items: data.map((d) => mapIssueToWorkItem(d, projectRef.path, projectRef)),
        error: undefined
      }
    },
    (err) => ({
      items: [],
      error: classifyListFetchError(err)
    })
  )
}

/** Todos are user-scoped; repoPath satisfies IPC validation rather than selecting their project. */
export async function listTodos(
  repoPath: string,
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {},
  options: {
    state?: GitLabTodoState
    action?: GitLabTodoAction
    throwOnError?: boolean
  } = {}
): Promise<GitLabTodo[]> {
  const projectRef = await getProjectRef(
    repoPath,
    await getGlabKnownHosts(connectionId, localGitOptions),
    connectionId,
    localGitOptions
  )
  if (connectionId && !projectRef) {
    return []
  }
  const state = normalizeGitLabTodoState(options.state)
  const action = normalizeGitLabTodoAction(options.action)
  const actionParam = action ? `&action=${encodeURIComponent(action)}` : ''
  return withGlabRequestSlot(
    async () => {
      // Bound the cross-project snapshot to the highest-priority todos.
      const { stdout } = await glabExecFileAsync(
        [
          'api',
          ...(projectRef ? glabHostnameArgs(projectRef, connectionId) : []),
          `todos?state=${state}&per_page=50${actionParam}`
        ],
        glabRepoExecOptions(repoPath, connectionId, localGitOptions)
      )
      type RESTTodo = {
        id?: number
        action_name?: string
        target_type?: string
        target?: {
          iid?: number
          title?: string
          web_url?: string
        } | null
        target_url?: string
        body?: string | null
        author?: { username?: string | null; avatar_url?: string | null } | null
        project?: { path_with_namespace?: string } | null
        updated_at?: string
        state?: string
      }
      const data = JSON.parse(stdout) as RESTTodo[]
      return data.map<GitLabTodo>((t) => {
        const body =
          typeof t.body === 'string' && t.body.trim().length > 0 ? t.body.trim() : undefined
        return {
          id: t.id ?? 0,
          actionName: t.action_name ?? '',
          targetType: t.target_type ?? '',
          targetIid: typeof t.target?.iid === 'number' ? t.target.iid : null,
          targetTitle: t.target?.title ?? '',
          targetUrl: t.target_url ?? t.target?.web_url ?? '',
          ...(body ? { body } : {}),
          projectPath: t.project?.path_with_namespace ?? '',
          authorUsername: t.author?.username ?? '',
          authorAvatarUrl: t.author?.avatar_url ?? '',
          updatedAt: t.updated_at ?? '',
          state: t.state === 'done' ? 'done' : 'pending'
        }
      })
    },
    options.throwOnError ? undefined : () => []
  )
}
