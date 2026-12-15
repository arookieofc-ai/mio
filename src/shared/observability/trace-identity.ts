export type TraceProvider = 'gh' | 'gl' | 'linear' | 'jira' | 'branch' | 'run'

export type ParsedTraceQuery =
  | { kind: 'trace'; traceKey: string }
  | { kind: 'pr'; prKey?: string; prNumber: number; repoSlug?: string; provider?: 'gh' | 'gl' }
  | { kind: 'sha'; sha: string }
  | { kind: 'issue-number'; number: number; repoSlug?: string }

const GITHUB_URL_RE =
  /^https?:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/(issues|pull)\/(\d+)(?:[/?#].*)?$/i
const GITLAB_URL_RE = /^https?:\/\/[^/\s]+\/(.+?)\/-\/(issues|merge_requests)\/(\d+)(?:[/?#].*)?$/i
const EXPLICIT_TRACE_KEY_RE = /^(gh|gl|linear|jira|branch|run):(.+)$/i
const LINEAR_OR_JIRA_RE = /^([A-Z][A-Z0-9]{1,9}-\d+)$/
const SHA_RE = /^[0-9a-f]{7,40}$/i
const HASH_NUMBER_RE = /^#?(\d+)$/
const REPO_HASH_NUMBER_RE = /^([^/\s#!]+\/[^/\s#!]+)(#|!)(\d+)$/

function normalizeRepoSlug(raw: string | undefined): string | undefined {
  const cleaned = raw
    ?.trim()
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '')
  return cleaned ? cleaned.toLowerCase() : undefined
}

export function formatGitHubIssueKey(number: number, repoSlug?: string): string {
  const slug = normalizeRepoSlug(repoSlug)
  return slug ? `gh:${slug}#${number}` : `gh:#${number}`
}

export function formatGitLabIssueKey(number: number, repoSlug?: string): string {
  const slug = normalizeRepoSlug(repoSlug)
  return slug ? `gl:${slug}#${number}` : `gl:#${number}`
}

export function formatLinearIssueKey(identifier: string): string {
  return `linear:${identifier.trim().toUpperCase()}`
}

export function formatJiraIssueKey(identifier: string): string {
  return `jira:${identifier.trim().toUpperCase()}`
}

export function formatBranchTraceKey(branch: string): string {
  const cleaned = branch.trim().replace(/^refs\/heads\//, '')
  return `branch:${cleaned}`
}

export function formatRunTraceKey(runId: string): string {
  return `run:${runId.trim()}`
}

export function formatPrKey(provider: 'gh' | 'gl', number: number, repoSlug?: string): string {
  const slug = normalizeRepoSlug(repoSlug)
  const sep = provider === 'gl' ? '!' : '#'
  return slug ? `${provider}:${slug}${sep}${number}` : `${provider}:${sep}${number}`
}

export function extractIssueKeyFromBranch(
  branch: string | null | undefined,
  defaultRepoSlug?: string
): string | undefined {
  const cleaned = branch?.trim().replace(/^refs\/heads\//, '')
  if (!cleaned) {
    return undefined
  }
  const linearMatch = /(?:^|[/_\-\s])([A-Z][A-Z0-9]{1,9}-\d+)(?:$|[/_\-\s])/.exec(cleaned)
  if (linearMatch?.[1]) {
    return formatLinearIssueKey(linearMatch[1])
  }
  const issuePatterns = [
    /(?:^|[/_-])(?:issue|gh|fix|feat|bug|chore)[/_-]?#?(\d+)(?:$|[/_-])/i,
    /#(\d+)(?:$|[/_-])/
  ]
  for (const pattern of issuePatterns) {
    const match = pattern.exec(cleaned)
    if (match?.[1]) {
      const num = Number.parseInt(match[1], 10)
      if (Number.isInteger(num) && num > 0) {
        return formatGitHubIssueKey(num, defaultRepoSlug)
      }
    }
  }
  return undefined
}

export function resolveTraceKeyFromContext(input: {
  githubIssue?: { repository?: string; number?: number } | null
  gitlabIssue?: { repository?: string; number?: number } | null
  linearIssue?: string | null
  jiraIssue?: string | null
  branch?: string | null
  runId?: string | null
  defaultRepoSlug?: string
}): string | undefined {
  if (input.githubIssue?.number && input.githubIssue.number > 0) {
    return formatGitHubIssueKey(
      input.githubIssue.number,
      input.githubIssue.repository ?? input.defaultRepoSlug
    )
  }
  if (input.gitlabIssue?.number && input.gitlabIssue.number > 0) {
    return formatGitLabIssueKey(
      input.gitlabIssue.number,
      input.gitlabIssue.repository ?? input.defaultRepoSlug
    )
  }
  if (input.linearIssue?.trim()) {
    return formatLinearIssueKey(input.linearIssue)
  }
  if (input.jiraIssue?.trim()) {
    return formatJiraIssueKey(input.jiraIssue)
  }
  const fromBranch = extractIssueKeyFromBranch(input.branch, input.defaultRepoSlug)
  if (fromBranch) {
    return fromBranch
  }
  if (input.branch?.trim()) {
    return formatBranchTraceKey(input.branch)
  }
  if (input.runId?.trim()) {
    return formatRunTraceKey(input.runId)
  }
  return undefined
}

/** Parse a user or agent query (issue key, URL, PR ref, branch, run ID, or commit SHA). */
export function parseTraceQuery(raw: string, defaultRepoSlug?: string): ParsedTraceQuery {
  const value = raw.trim()
  const ghUrl = GITHUB_URL_RE.exec(value)
  if (ghUrl?.[1] && ghUrl[2] && ghUrl[3]) {
    const num = Number.parseInt(ghUrl[3], 10)
    const repo = normalizeRepoSlug(ghUrl[1])
    if (ghUrl[2].toLowerCase() === 'pull') {
      return {
        kind: 'pr',
        provider: 'gh',
        repoSlug: repo,
        prNumber: num,
        prKey: formatPrKey('gh', num, repo)
      }
    }
    return { kind: 'trace', traceKey: formatGitHubIssueKey(num, repo) }
  }
  const glUrl = GITLAB_URL_RE.exec(value)
  if (glUrl?.[1] && glUrl[2] && glUrl[3]) {
    const num = Number.parseInt(glUrl[3], 10)
    const repo = normalizeRepoSlug(glUrl[1])
    if (glUrl[2].toLowerCase() === 'merge_requests') {
      return {
        kind: 'pr',
        provider: 'gl',
        repoSlug: repo,
        prNumber: num,
        prKey: formatPrKey('gl', num, repo)
      }
    }
    return { kind: 'trace', traceKey: formatGitLabIssueKey(num, repo) }
  }
  const prPrefix = /^(?:pr|mr)[:#\s!]*(\d+)$/i.exec(value)
  if (prPrefix?.[1]) {
    const num = Number.parseInt(prPrefix[1], 10)
    const provider: 'gh' | 'gl' = value.toLowerCase().startsWith('mr') ? 'gl' : 'gh'
    return {
      kind: 'pr',
      provider,
      prNumber: num,
      ...(defaultRepoSlug
        ? {
            repoSlug: normalizeRepoSlug(defaultRepoSlug),
            prKey: formatPrKey(provider, num, defaultRepoSlug)
          }
        : {})
    }
  }
  const explicit = EXPLICIT_TRACE_KEY_RE.exec(value)
  if (explicit?.[1] && explicit[2]) {
    const prefix = explicit[1].toLowerCase()
    const rest = explicit[2].trim()
    if (prefix === 'gl' && rest.includes('!')) {
      const idx = rest.lastIndexOf('!')
      const num = Number.parseInt(rest.slice(idx + 1), 10)
      const slug = normalizeRepoSlug(rest.slice(0, idx))
      if (Number.isInteger(num) && num > 0) {
        return {
          kind: 'pr',
          provider: 'gl',
          repoSlug: slug,
          prNumber: num,
          prKey: formatPrKey('gl', num, slug)
        }
      }
    }
    return {
      kind: 'trace',
      traceKey:
        prefix === 'linear' || prefix === 'jira'
          ? `${prefix}:${rest.toUpperCase()}`
          : `${prefix}:${prefix === 'gh' || prefix === 'gl' ? rest.toLowerCase() : rest}`
    }
  }
  const repoNum = REPO_HASH_NUMBER_RE.exec(value)
  if (repoNum?.[1] && repoNum[2] && repoNum[3]) {
    const num = Number.parseInt(repoNum[3], 10)
    const slug = normalizeRepoSlug(repoNum[1])
    if (repoNum[2] === '!') {
      return {
        kind: 'pr',
        provider: 'gl',
        repoSlug: slug,
        prNumber: num,
        prKey: formatPrKey('gl', num, slug)
      }
    }
    return { kind: 'trace', traceKey: formatGitHubIssueKey(num, slug) }
  }
  const linearOrJira = LINEAR_OR_JIRA_RE.exec(value)
  if (linearOrJira?.[1]) {
    return { kind: 'trace', traceKey: formatLinearIssueKey(linearOrJira[1]) }
  }
  if (SHA_RE.test(value)) {
    return { kind: 'sha', sha: value.toLowerCase() }
  }
  const hashNum = HASH_NUMBER_RE.exec(value)
  if (hashNum?.[1]) {
    const num = Number.parseInt(hashNum[1], 10)
    if (Number.isInteger(num) && num > 0) {
      return { kind: 'issue-number', number: num, repoSlug: normalizeRepoSlug(defaultRepoSlug) }
    }
  }
  return { kind: 'trace', traceKey: value }
}

/** Extract PR/MR number from a single commit subject or body (O(1), never scans repo history). */
export function extractPrFromCommitMessage(
  message: string
): { provider: 'gh' | 'gl'; number: number; repoSlug?: string } | null {
  const firstLine = message.split(/\r?\n/, 1)[0]?.trim() ?? ''
  const squashMatch = /\(#(\d+)\)\s*$/.exec(firstLine)
  if (squashMatch?.[1]) {
    return { provider: 'gh', number: Number.parseInt(squashMatch[1], 10) }
  }
  const mergePrMatch = /^Merge pull request #(\d+)\b/i.exec(firstLine)
  if (mergePrMatch?.[1]) {
    return { provider: 'gh', number: Number.parseInt(mergePrMatch[1], 10) }
  }
  const gitlabMrMatch = /See merge request ([^\s!]+)!(\d+)/i.exec(message)
  if (gitlabMrMatch?.[2]) {
    return {
      provider: 'gl',
      number: Number.parseInt(gitlabMrMatch[2], 10),
      repoSlug: normalizeRepoSlug(gitlabMrMatch[1])
    }
  }
  const simpleMrMatch = /\(!(\d+)\)\s*$/.exec(firstLine)
  if (simpleMrMatch?.[1]) {
    return { provider: 'gl', number: Number.parseInt(simpleMrMatch[1], 10) }
  }
  return null
}
