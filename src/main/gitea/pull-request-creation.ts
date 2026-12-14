import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import { hostedReviewSshConnectionId } from '../source-control/hosted-review-execution-host'
import {
  classifyHostedPullRequestCreationError,
  createAndSettleHostedPullRequest
} from '../source-control/hosted-review-creation-settlement'
import type {
  CreateHostedReviewInput,
  CreateHostedReviewResult
} from '../../shared/source-control/hosted-review/hosted-review-contracts'
import {
  missingHostedPullRequestRemote,
  unsupportedHostedReviewProvider,
  validateHostedPullRequestInput
} from '../source-control/hosted-review-creation-input'
import {
  hostedReviewJsonPost,
  requestHostedReviewJson
} from '../source-control/hosted-review-api-request'
import {
  getHostedReviewLocalGitOptions,
  type HostedReviewExecutionOptions
} from '../source-control/hosted-review-git-options'
import { resolveHostedReviewBody } from '../source-control/pull-request-template'
import { getGiteaPullRequestForBranch, invalidateGiteaPullRequestScanForRepo } from './client'
import { mapGiteaPullRequest, type RawGiteaPullRequest } from './pull-request-mappers'
import { getGiteaRepoRef, type GiteaRepoRef } from './repository-ref'
import { nonEmptyEnvValue as envValue } from '../lib/nonempty-env-value'

const CREATE_REQUEST_TIMEOUT_MS = 60_000

function normalizeApiBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '')
  return /\/api\/v1$/i.test(trimmed) ? trimmed : `${trimmed}/api/v1`
}

function configuredApiBaseUrl(repo: GiteaRepoRef): string {
  const configured = envValue('MIO_GITEA_API_BASE_URL')
  return configured ? normalizeApiBaseUrl(configured) : repo.apiBaseUrl
}

export function isGiteaReviewCreationAuthenticated(): boolean {
  return envValue('MIO_GITEA_TOKEN') !== null
}

function authHeaders(): Record<string, string> {
  const token = envValue('MIO_GITEA_TOKEN')
  return token ? { Authorization: `token ${token}` } : {}
}

function apiUrl(repo: GiteaRepoRef, path: string): URL {
  return new URL(`${configuredApiBaseUrl(repo).replace(/\/+$/, '')}${path}`)
}

function encodedRepoPath(repo: GiteaRepoRef): string {
  return `${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`
}

function classifyCreateError(error: unknown): CreateHostedReviewResult {
  return classifyHostedPullRequestCreationError(error, {
    provider: 'Gitea',
    tokenEnvironmentVariable: 'MIO_GITEA_TOKEN',
    existingReviewMarker: 'already open'
  })
}

async function findExistingPullRequest(
  repoPath: string,
  head: string,
  connectionId?: string | null,
  options: HostedReviewExecutionOptions = {}
): Promise<{ number: number; url: string } | null> {
  // A create attempt may already have mutated the remote; discard pre-POST listings.
  const repo = await getGiteaRepoRef(
    repoPath,
    connectionId,
    getHostedReviewLocalGitOptions(options)
  )
  if (repo) {
    invalidateGiteaPullRequestScanForRepo(repo)
  }
  const existing = await getGiteaPullRequestForBranch(repoPath, head, null, connectionId, options)
  return existing ? { number: existing.number, url: existing.url } : null
}

export async function createGiteaPullRequest(
  repoPath: string,
  input: CreateHostedReviewInput,
  executionHostId: ExecutionHostId,
  options: HostedReviewExecutionOptions = {}
): Promise<CreateHostedReviewResult> {
  if (input.provider !== 'gitea') {
    return unsupportedHostedReviewProvider()
  }

  // The Gitea REST calls run on this client; only the git reads under them are routed.
  const connectionId = hostedReviewSshConnectionId(executionHostId)

  const repo = await getGiteaRepoRef(
    repoPath,
    connectionId,
    getHostedReviewLocalGitOptions(options)
  )
  if (!repo) {
    return missingHostedPullRequestRemote('a Gitea')
  }

  const validated = validateHostedPullRequestInput(input)
  if (!validated.ok) {
    return validated
  }
  const { base, head, title } = validated

  const body = await resolveHostedReviewBody(input, repoPath, { connectionId })
  // Gitea has no draft field. It marks a draft by the default WIP: or [WIP] title prefix.
  const requestBody = {
    base,
    head,
    title: input.draft && !/^(wip:|\[wip\])/i.test(title) ? `WIP: ${title}` : title,
    body
  }

  return createAndSettleHostedPullRequest(
    async () => {
      const raw = await requestHostedReviewJson<RawGiteaPullRequest>(
        apiUrl(repo, `/repos/${encodedRepoPath(repo)}/pulls`),
        hostedReviewJsonPost(authHeaders(), JSON.stringify(requestBody)),
        CREATE_REQUEST_TIMEOUT_MS
      )
      const created = mapGiteaPullRequest(raw, 'neutral')
      if (created) {
        invalidateGiteaPullRequestScanForRepo(repo)
      }
      return created
    },
    () => findExistingPullRequest(repoPath, head, connectionId, options),
    classifyCreateError
  )
}
