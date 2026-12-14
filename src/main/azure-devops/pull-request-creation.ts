import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import { hostedReviewSshConnectionId } from '../source-control/hosted-review-execution-host'
import {
  getHostedReviewLocalGitOptions,
  type HostedReviewExecutionOptions
} from '../source-control/hosted-review-git-options'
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
  HostedReviewApiRequestError,
  hostedReviewJsonPost,
  requestHostedReviewJson
} from '../source-control/hosted-review-api-request'
import { resolveHostedReviewBody } from '../source-control/pull-request-template'
import {
  AZURE_DEVOPS_MAX_REQUEST_ATTEMPTS,
  azureDevOpsAuthHeaders,
  azureDevOpsApiVersionForOrigin,
  recordAzureDevOpsApiVersionRejection,
  resolveAzureDevOpsGitApiBaseUrl
} from './azure-devops-api-request'
import { getAzureDevOpsPullRequestForBranch } from './client'
import { mapAzureDevOpsPullRequest, type RawAzureDevOpsPullRequest } from './pull-request-mappers'
import { getAzureDevOpsRepoRef, type AzureDevOpsRepoRef } from './repository-ref'
import { nonEmptyEnvValue as envValue } from '../lib/nonempty-env-value'

const CREATE_REQUEST_TIMEOUT_MS = 60_000

type AzureDevOpsCreateAuthConfig = {
  pat: string | null
  accessToken: string | null
  username: string | null
}

function getAuthConfig(): AzureDevOpsCreateAuthConfig {
  return {
    pat: envValue('MIO_AZURE_DEVOPS_TOKEN') ?? envValue('MIO_AZURE_DEVOPS_PAT'),
    accessToken: envValue('MIO_AZURE_DEVOPS_ACCESS_TOKEN'),
    username: envValue('MIO_AZURE_DEVOPS_USERNAME')
  }
}

export function isAzureDevOpsReviewCreationAuthenticated(): boolean {
  const config = getAuthConfig()
  return Boolean(config.pat || config.accessToken)
}

function apiUrl(repo: AzureDevOpsRepoRef, path: string): URL {
  const baseUrl = resolveAzureDevOpsGitApiBaseUrl(repo)
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}${path}`)
  url.searchParams.set('api-version', azureDevOpsApiVersionForOrigin(url.origin))
  return url
}

// Version rejections precede PR creation, so retrying them is safe.
async function requestCreatePullRequest(
  repo: AzureDevOpsRepoRef,
  path: string,
  init: Omit<RequestInit, 'signal'>
): Promise<RawAzureDevOpsPullRequest> {
  for (let attempt = 1; ; attempt++) {
    const url = apiUrl(repo, path)
    try {
      return await requestHostedReviewJson<RawAzureDevOpsPullRequest>(
        url,
        init,
        CREATE_REQUEST_TIMEOUT_MS
      )
    } catch (error) {
      if (
        attempt >= AZURE_DEVOPS_MAX_REQUEST_ATTEMPTS ||
        !(error instanceof HostedReviewApiRequestError) ||
        !recordAzureDevOpsApiVersionRejection(url, error.status, error.message)
      ) {
        throw error
      }
    }
  }
}

function encodePathSegment(value: string): string {
  return encodeURIComponent(value)
}

function azureBranchRef(branch: string): string {
  return `refs/heads/${branch.replace(/^refs\/heads\//, '')}`
}

function classifyCreateError(error: unknown): CreateHostedReviewResult {
  return classifyHostedPullRequestCreationError(error, {
    provider: 'Azure DevOps',
    tokenEnvironmentVariable: 'MIO_AZURE_DEVOPS_TOKEN',
    existingReviewMarker: 'active pull request'
  })
}

async function findExistingPullRequest(
  repoPath: string,
  head: string,
  connectionId?: string | null,
  options: HostedReviewExecutionOptions = {}
): Promise<{ number: number; url: string } | null> {
  const existing = await getAzureDevOpsPullRequestForBranch(
    repoPath,
    head,
    null,
    connectionId,
    options
  )
  return existing ? { number: existing.number, url: existing.url } : null
}

export async function createAzureDevOpsPullRequest(
  repoPath: string,
  input: CreateHostedReviewInput,
  executionHostId: ExecutionHostId,
  options: HostedReviewExecutionOptions = {}
): Promise<CreateHostedReviewResult> {
  if (input.provider !== 'azure-devops') {
    return unsupportedHostedReviewProvider()
  }

  // The Azure DevOps REST calls run on this client; only the git reads under them are routed.
  const connectionId = hostedReviewSshConnectionId(executionHostId)

  const repo = await getAzureDevOpsRepoRef(
    repoPath,
    connectionId,
    getHostedReviewLocalGitOptions(options)
  )
  if (!repo) {
    return missingHostedPullRequestRemote('an Azure DevOps')
  }

  const validated = validateHostedPullRequestInput(input)
  if (!validated.ok) {
    return validated
  }
  const { base, head, title } = validated

  const body = await resolveHostedReviewBody(input, repoPath, { connectionId })
  const requestBody = {
    sourceRefName: azureBranchRef(head),
    targetRefName: azureBranchRef(base),
    title,
    description: body,
    ...(input.draft ? { isDraft: true } : {})
  }

  return createAndSettleHostedPullRequest(
    async () => {
      const raw = await requestCreatePullRequest(
        repo,
        `/_apis/git/repositories/${encodePathSegment(repo.repository)}/pullRequests`,
        hostedReviewJsonPost(azureDevOpsAuthHeaders(getAuthConfig()), JSON.stringify(requestBody))
      )
      return mapAzureDevOpsPullRequest(raw, 'neutral', repo.webBaseUrl)
    },
    () => findExistingPullRequest(repoPath, head, connectionId, options),
    classifyCreateError
  )
}
