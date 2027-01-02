import type { GitLabAssignableUser } from '../../../shared/gitlab/gitlab-types'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import { mapGitLabUser, type GitLabRawUser } from './gitlab-assignable-user-mapping'
import { withGlabRequestSlot } from '../requests/glab-request-admission'
import type { LocalGitExecOptions } from './gitlab-known-host-probe'
import { resolvePreferredProject } from '../issues/gitlab-issue-source-resolution'
import { fetchAllGitLabPages } from '../requests/gitlab-paginated-list'
import { encodedProject } from './project-path-encoding'

type GitLabRawLabel = { name?: string | null } | null

function projectOptionList<Row, Item>(
  endpoint: 'labels' | 'members/all',
  mapRows: (rows: Row[]) => Item[]
) {
  return async (
    repoPath: string,
    preference?: IssueSourcePreference,
    connectionId?: string | null,
    localGitOptions: LocalGitExecOptions = {}
  ): Promise<Item[]> => {
    const projectRef = await resolvePreferredProject(
      repoPath,
      preference,
      connectionId,
      localGitOptions
    )
    if (!projectRef) {
      return []
    }
    return withGlabRequestSlot(
      async () => {
        const rows = await fetchAllGitLabPages<Row>(
          repoPath,
          projectRef,
          `projects/${encodedProject(projectRef.path)}/${endpoint}`,
          connectionId,
          localGitOptions
        )
        return mapRows(rows)
      },
      () => []
    )
  }
}

export const listLabels = projectOptionList<GitLabRawLabel, string>('labels', (labels) =>
  labels.flatMap((label) => (label?.name ? [label.name] : []))
)

// Include members inherited from parent groups.
export const listAssignableUsers = projectOptionList<GitLabRawUser | null, GitLabAssignableUser>(
  'members/all',
  (members) => members.map(mapGitLabUser).filter((user) => user !== null)
)
