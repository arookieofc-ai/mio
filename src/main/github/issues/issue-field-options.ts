import type { GhAccountBinding } from '../../../shared/github/accounts/account-binding'
import type { GitHubAssignableUser } from '../../../shared/github/pull-requests/pull-request-types'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../shared/github/repositories/repository-identity'
import {
  normalizeGitHubLabelColor,
  type GitHubLabelEntry,
  type GitHubLabelListItem
} from '../../../shared/github/work-items/label-colors'
import type { IssueSourcePreference } from '../../../shared/repository/repo-types'
import type { LocalGitExecOptions } from '../repositories/github-repository-identity'
import { resolveIssueGitHubRepoExecution } from '../repositories/github-api-repository'
import { withGitHubOperationSlot } from '../execution/github-operation-slots'
import { ghExecFileAsync } from '../../git/command-runner/hosted-cli/gh-exec-file'

async function readIssueFieldOptions<Item>(
  buildArgs: (owner: string, repo: string) => string[],
  parse: (stdout: string) => Item[],
  ...execution: Parameters<typeof resolveIssueGitHubRepoExecution>
): Promise<Item[]> {
  const { ownerRepo, ghOptions } = await resolveIssueGitHubRepoExecution(...execution)
  if (!ownerRepo) {
    return []
  }
  return withGitHubOperationSlot(
    async () => {
      const { stdout } = await ghExecFileAsync(
        buildArgs(ownerRepo.owner, ownerRepo.repo),
        ghOptions
      )
      return parse(stdout)
    },
    () => []
  )
}

export function buildRepositoryLabelsApiArgs(
  owner: string,
  repo: string,
  includeColors: boolean
): string[] {
  return [
    'api',
    '--paginate',
    `repos/${owner}/${repo}/labels?per_page=100`,
    '--jq',
    includeColors ? '.[] | {name, color}' : '.[].name'
  ]
}

export function listLabels(
  repoPath: string,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {},
  repositoryOverride?: GitHubOwnerRepo | null,
  expectedGhAccount?: GhAccountBinding | null,
  includeColors = false
): Promise<GitHubLabelListItem[]> {
  return readIssueFieldOptions<GitHubLabelListItem>(
    (owner, repo) => buildRepositoryLabelsApiArgs(owner, repo, includeColors),
    includeColors ? parseLabelColorNdjson : (stdout) => stdout.split(/\r?\n/).filter(Boolean),
    repoPath,
    preference,
    connectionId,
    localGitOptions,
    repositoryOverride,
    expectedGhAccount
  )
}

export function parseLabelColorNdjson(stdout: string): GitHubLabelEntry[] {
  const entries: GitHubLabelEntry[] = []
  for (const line of stdout.split('\n')) {
    if (!line.trim()) {
      continue
    }
    try {
      const parsed: unknown = JSON.parse(line)
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'name' in parsed &&
        typeof parsed.name === 'string' &&
        parsed.name.length > 0
      ) {
        const color = normalizeGitHubLabelColor('color' in parsed ? parsed.color : undefined)
        entries.push(color ? { name: parsed.name, color } : { name: parsed.name })
      }
    } catch {
      // Keep other labels when a page contains a malformed line.
    }
  }
  return entries
}

export function listAssignableUsers(
  repoPath: string,
  preference?: IssueSourcePreference,
  connectionId?: string | null,
  localGitOptions: LocalGitExecOptions = {},
  repositoryOverride?: GitHubOwnerRepo | null,
  expectedGhAccount?: GhAccountBinding | null
): Promise<GitHubAssignableUser[]> {
  // REST pagination covers all assignees; jq emits NDJSON instead of concatenated page arrays.
  return readIssueFieldOptions(
    (owner, repo) => [
      'api',
      '--paginate',
      `repos/${owner}/${repo}/assignees?per_page=100`,
      '--jq',
      '.[] | {login, avatar_url}'
    ],
    parseAssignableUsers,
    repoPath,
    preference,
    connectionId,
    localGitOptions,
    repositoryOverride,
    expectedGhAccount
  )
}

function parseAssignableUsers(stdout: string): GitHubAssignableUser[] {
  type RESTAssignee = { login?: string; avatar_url?: string | null }
  const users: GitHubAssignableUser[] = []
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) {
      continue
    }
    try {
      const user = JSON.parse(trimmed) as RESTAssignee
      if (user.login) {
        users.push({
          login: user.login,
          name: null,
          avatarUrl: user.avatar_url ?? ''
        })
      }
    } catch {
      // Skip malformed NDJSON lines defensively.
    }
  }
  return users
}
