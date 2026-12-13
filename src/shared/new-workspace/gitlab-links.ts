const GL_ITEM_PATH_FULL_RE = /^\/(.+)\/-\/(issues|work_items|merge_requests)\/(\d+)(?:\/.*)?$/i

/** GitLab serves incidents at /-/issues/incident/<iid>; normalize to the /-/issues/<iid> route. */
export function toGitLabIssueRoutePath(pathname: string): string {
  return pathname.replace(/\/-\/issues\/incident\/(?=\d)/, '/-/issues/')
}

export type ProjectSlug = {
  /** GitLab hostname, preserving self-hosted instances from pasted URLs. */
  host: string
  /** Full GitLab project path including any nested groups. */
  path: string
}

/** Read project host/path, iid and type from a recognizable GitLab work-item URL. */
export function parseGitLabIssueOrMRLink(input: string): {
  slug: ProjectSlug
  number: number
  type: 'issue' | 'mr'
} | null {
  const trimmed = input.trim()
  if (!trimmed) {
    return null
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }

  const match = GL_ITEM_PATH_FULL_RE.exec(toGitLabIssueRoutePath(url.pathname))
  if (!match) {
    return null
  }

  const path = match[1]
  // Projects require group/project, unlike single-segment user/group roots.
  if (!path.includes('/')) {
    return null
  }

  return {
    slug: { host: url.host, path },
    type: match[2].toLowerCase() === 'merge_requests' ? 'mr' : 'issue',
    number: Number.parseInt(match[3], 10)
  }
}
