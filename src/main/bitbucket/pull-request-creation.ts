import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import { errorMessage as apiErrorMessage } from '../../shared/errors/error-message'
import { hostedReviewSshConnectionId } from '../source-control/hosted-review-execution-host'
import {
  hostedReviewAlreadyExists,
  hostedReviewUnconfirmed,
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
import { authHeaders, getEnvAuthConfig, hasAuth } from './bitbucket-auth-config'
import { resolveBitbucketAuthConfig } from './resolve-auth'
import { hasStoredBitbucketCredential } from './credential-store'
import { getBitbucketPullRequestForBranch } from './client'
import { mapBitbucketPullRequest, type RawBitbucketPullRequest } from './pull-request-mappers'
import { getBitbucketRepoRef, type BitbucketRepoRef } from './repository-ref'
import type { HostedReviewExecutionOptions } from '../source-control/hosted-review-git-options'
import { getHostedReviewLocalGitOptions } from '../source-control/hosted-review-git-options'

const CREATE_REQUEST_TIMEOUT_MS = 60_000

// Sidebar eligibility must avoid keychain prompts; creation validates the actual credential.
export async function isBitbucketReviewCreationAuthenticated(): Promise<boolean> {
  return hasAuth(getEnvAuthConfig()) || (await hasStoredBitbucketCredential())
}

function encodedRepoPath(repo: BitbucketRepoRef): string {
  return `${encodeURIComponent(repo.workspace)}/${encodeURIComponent(repo.repoSlug)}`
}

function classifyCreateError(error: unknown): CreateHostedReviewResult {
  const message = apiErrorMessage(error)
  if (message) {
    console.warn('createBitbucketPullRequest failed:', message)
  }
  const lower = message.toLowerCase()
  const status = error instanceof HostedReviewApiRequestError ? error.status : null
  if (status === 401 || status === 403 || (status === null && lower.includes('unauthorized'))) {
    return {
      ok: false,
      code: 'auth_required',
      error:
        'Create PR failed: Bitbucket is not authenticated. Next step: connect Bitbucket in Settings > Integrations, or set MIO_BITBUCKET_* in this environment.',
      reason: 'auth_required'
    }
  }
  // Duplicate branches return HTTP 400, so inspect the message.
  if (lower.includes('already exists') || lower.includes('already a pull request')) {
    return hostedReviewAlreadyExists('pull-request')
  }
  if (error instanceof HostedReviewApiRequestError && error.unconfirmed) {
    return hostedReviewUnconfirmed('pull-request')
  }
  if (status === 400 || status === 422) {
    return {
      ok: false,
      code: 'validation',
      error:
        'Create PR failed: Bitbucket rejected the pull request. Check the base branch and branch state, then try again.',
      reason: 'rejected'
    }
  }
  if (status === 404) {
    return {
      ok: false,
      code: 'validation',
      error:
        'Create PR failed: Bitbucket could not find the repository. Check that the credential has write access to it.',
      reason: 'repository_not_found'
    }
  }
  return {
    ok: false,
    code: 'unknown',
    error: 'Create PR failed: Bitbucket could not create the pull request. Try again in a moment.',
    reason: 'create_failed'
  }
}

async function findExistingPullRequest(
  repoPath: string,
  head: string,
  connectionId?: string | null,
  options: HostedReviewExecutionOptions = {}
): Promise<{ number: number; url: string } | null> {
  const existing = await getBitbucketPullRequestForBranch(
    repoPath,
    head,
    null,
    connectionId,
    options
  )
  return existing ? { number: existing.number, url: existing.url } : null
}

export async function createBitbucketPullRequest(
  repoPath: string,
  input: CreateHostedReviewInput,
  executionHostId: ExecutionHostId,
  options: HostedReviewExecutionOptions = {}
): Promise<CreateHostedReviewResult> {
  if (input.provider !== 'bitbucket') {
    return unsupportedHostedReviewProvider()
  }

  // The Bitbucket REST calls run on this client; only the git reads under them are routed.
  const connectionId = hostedReviewSshConnectionId(executionHostId)

  const config = await resolveBitbucketAuthConfig()
  if (!hasAuth(config)) {
    return {
      ok: false,
      code: 'auth_required',
      error:
        'Create PR failed: Bitbucket is not connected. Next step: connect Bitbucket in Settings > Integrations.',
      reason: 'auth_required'
    }
  }

  const repo = await getBitbucketRepoRef(
    repoPath,
    connectionId,
    getHostedReviewLocalGitOptions(options)
  )
  if (!repo) {
    return missingHostedPullRequestRemote('a Bitbucket')
  }

  const validated = validateHostedPullRequestInput(input)
  if (!validated.ok) {
    return validated
  }
  const { base, head, title } = validated
  // Ignore saved draft defaults because Bitbucket's composer has no control to clear them.
  const description = await resolveHostedReviewBody(input, repoPath, { connectionId })
  const requestBody = {
    title,
    description,
    source: { branch: { name: head } },
    destination: { branch: { name: base } }
  }

  return createAndSettleHostedPullRequest(
    async () => {
      const raw = await requestHostedReviewJson<RawBitbucketPullRequest>(
        new URL(
          `${config.baseUrl.replace(/\/+$/, '')}/repositories/${encodedRepoPath(repo)}/pullrequests`
        ),
        hostedReviewJsonPost(authHeaders(config), JSON.stringify(requestBody)),
        CREATE_REQUEST_TIMEOUT_MS
      )
      return mapBitbucketPullRequest(raw, 'neutral')
    },
    () => findExistingPullRequest(repoPath, head, connectionId, options),
    classifyCreateError
  )
}
