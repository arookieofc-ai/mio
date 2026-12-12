import type { GitHubAssignableUser } from '../mobile-tasks-provider-detail-types'

export function mergeGitHubReviewerRequests(
  existing: readonly GitHubAssignableUser[],
  reviewers: readonly string[]
): GitHubAssignableUser[] {
  const byLogin = new Map<string, GitHubAssignableUser>()
  for (const reviewer of existing) {
    const login = reviewer.login.trim()
    if (login) {
      byLogin.set(login.toLowerCase(), reviewer)
    }
  }
  for (const login of reviewers) {
    const normalized = login.trim().replace(/^@/, '')
    if (normalized && !byLogin.has(normalized.toLowerCase())) {
      byLogin.set(normalized.toLowerCase(), {
        login: normalized,
        name: null,
        avatarUrl: null
      })
    }
  }
  return Array.from(byLogin.values())
}
