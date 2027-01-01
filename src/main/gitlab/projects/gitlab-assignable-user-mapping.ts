import type { GitLabAssignableUser } from '../../../shared/gitlab/gitlab-types'

export type GitLabRawUser = {
  id?: number
  username?: string | null
  name?: string | null
  avatar_url?: string | null
  state?: string | null
}

export function mapGitLabUser(raw: GitLabRawUser | null | undefined): GitLabAssignableUser | null {
  return raw === null || raw === undefined ? null : mapGitLabReviewer(raw)
}

// A malformed null reviewer in a mutation response must still fail the update.
export function mapGitLabReviewer(raw: GitLabRawUser): GitLabAssignableUser | null {
  if (!raw.username) {
    return null
  }
  return {
    ...(typeof raw.id === 'number' ? { id: raw.id } : {}),
    username: raw.username,
    name: raw.name ?? null,
    avatarUrl: raw.avatar_url ?? '',
    ...(raw.state !== undefined ? { state: raw.state } : {})
  }
}
